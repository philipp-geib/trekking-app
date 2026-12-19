// Android: Health Connect lesen (Nutzer 18.12.: Zusammenspiel App ↔ Uhr). Uhren-Apps (Garmin Connect, Samsung Health, Fitbit, Coros …)
// legen dort Trainings, Schlaf und Puls ab; TREKKING liest nur, schreibt nichts. Rechte fragt das System in seinem eigenen Dialog ab,
// je Art einzeln (kinds: exercise, route, hr, sleep, restHr, hrv). Rohwerte gehen unverändert an die Seite (Auswertung dort, mit Tests).
package expo.modules.healthconnect

import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.records.ExerciseRouteResult
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.time.Instant
import kotlin.reflect.KClass

private val PERMS = mapOf(
  "exercise" to "android.permission.health.READ_EXERCISE",
  "route" to "android.permission.health.READ_EXERCISE_ROUTES",
  "hr" to "android.permission.health.READ_HEART_RATE",
  "sleep" to "android.permission.health.READ_SLEEP",
  "restHr" to "android.permission.health.READ_RESTING_HEART_RATE",
  "hrv" to "android.permission.health.READ_HEART_RATE_VARIABILITY"
)

/** Rechte-Dialog von Health Connect als Expo-Vertrag (Eingabe muss Serializable sein → HashSet) */
private class PermissionContract : AppContextActivityResultContract<HashSet<String>, Set<String>> {
  private val inner = PermissionController.createRequestPermissionResultContract()
  override fun createIntent(context: Context, input: HashSet<String>): Intent = inner.createIntent(context, input)
  override fun parseResult(input: HashSet<String>, resultCode: Int, intent: Intent?): Set<String> = inner.parseResult(resultCode, intent)
}

class HealthConnectModule : Module() {
  private val ctx: Context get() = appContext.reactContext ?: throw IllegalStateException("kein Kontext")
  private val client get() = HealthConnectClient.getOrCreate(ctx)
  private lateinit var launcher: AppContextActivityResultLauncher<HashSet<String>, Set<String>>

  private fun state(): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return "missing"
    return when (HealthConnectClient.getSdkStatus(ctx)) {
      HealthConnectClient.SDK_AVAILABLE -> "ok"
      HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
      else -> "missing"
    }
  }

  private suspend fun granted(): List<String> {
    if (state() != "ok") return emptyList()
    val have = client.permissionController.getGrantedPermissions()
    return PERMS.filter { have.contains(it.value) }.keys.toList()
  }

  /** alle Einträge einer Art im Zeitraum (seitenweise, höchstens `max`) */
  private suspend fun <T : Record> all(type: KClass<T>, from: Double, to: Double, max: Int = 5000): List<T> {
    val out = ArrayList<T>()
    var token: String? = null
    do {
      val r = client.readRecords(
        ReadRecordsRequest(
          recordType = type,
          timeRangeFilter = TimeRangeFilter.between(Instant.ofEpochMilli(from.toLong()), Instant.ofEpochMilli(to.toLong())),
          pageSize = 1000,
          pageToken = token
        )
      )
      out.addAll(r.records)
      token = r.pageToken
    } while (token != null && out.size < max)
    return out
  }

  override fun definition() = ModuleDefinition {
    Name("HealthConnect")

    RegisterActivityContracts {
      launcher = registerForActivityResult(PermissionContract())
    }

    /** "ok" | "update" (Health Connect veraltet) | "missing" */
    Function("state") { state() }

    AsyncFunction("granted") Coroutine { -> granted() }

    /** Rechte-Dialog für die genannten Arten → danach erteilte Arten */
    AsyncFunction("ask") Coroutine { kinds: List<String> ->
      if (state() == "ok") {
        val want = HashSet(kinds.mapNotNull { PERMS[it] })
        if (want.isNotEmpty()) launcher.launch(want)
      }
      granted()
    }

    /** Trainings mit Weg (falls freigegeben): [{ id, start, end, type, title, source, route: [[lat, lng, ms, höhe|null]] | null }] */
    AsyncFunction("workouts") Coroutine { from: Double, to: Double ->
      all(ExerciseSessionRecord::class, from, to, 500).map { s ->
        val route = (s.exerciseRouteResult as? ExerciseRouteResult.Data)?.exerciseRoute?.route?.map {
          listOf(it.latitude, it.longitude, it.time.toEpochMilli().toDouble(), it.altitude?.inMeters)
        }
        mapOf(
          "id" to s.metadata.id,
          "start" to s.startTime.toEpochMilli().toDouble(),
          "end" to s.endTime.toEpochMilli().toDouble(),
          "type" to s.exerciseType,
          "title" to s.title,
          "source" to s.metadata.dataOrigin.packageName,
          "route" to route
        )
      }
    }

    /** Puls im Zeitraum: [[ms, Schläge]] */
    AsyncFunction("heart") Coroutine { from: Double, to: Double ->
      all(HeartRateRecord::class, from, to, 2000).flatMap { r -> r.samples.map { listOf(it.time.toEpochMilli().toDouble(), it.beatsPerMinute.toDouble()) } }
    }

    /** Rohwerte der Erholung: { sleep: [{ start, end, awake (ms), source }], restHr: [[ms, Schläge]], hrv: [[ms, RMSSD ms]] } – nur was freigegeben ist */
    AsyncFunction("recovery") Coroutine { from: Double, to: Double ->
      val have = granted()
      val sleep = if ("sleep" in have) all(SleepSessionRecord::class, from, to).map { s ->
        val awake = s.stages
          .filter { it.stage == SleepSessionRecord.STAGE_TYPE_AWAKE || it.stage == SleepSessionRecord.STAGE_TYPE_OUT_OF_BED || it.stage == SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED }
          .sumOf { it.endTime.toEpochMilli() - it.startTime.toEpochMilli() }
        mapOf(
          "start" to s.startTime.toEpochMilli().toDouble(),
          "end" to s.endTime.toEpochMilli().toDouble(),
          "awake" to awake.toDouble(),
          "source" to s.metadata.dataOrigin.packageName
        )
      } else emptyList()
      val rest = if ("restHr" in have) all(RestingHeartRateRecord::class, from, to).map { listOf(it.time.toEpochMilli().toDouble(), it.beatsPerMinute.toDouble()) } else emptyList()
      val hrv = if ("hrv" in have) all(HeartRateVariabilityRmssdRecord::class, from, to).map { listOf(it.time.toEpochMilli().toDouble(), it.heartRateVariabilityMillis) } else emptyList()
      mapOf("sleep" to sleep, "restHr" to rest, "hrv" to hrv)
    }
  }
}
