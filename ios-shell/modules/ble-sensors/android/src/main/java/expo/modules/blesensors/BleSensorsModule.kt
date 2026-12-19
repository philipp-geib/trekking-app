// Android: Bluetooth-Sensoren für die geführte Einheit und die Werte der Navigation (Nutzer 18.12.) – Wattmesser (Cycling Power 0x1818,
// Messung 0x2A63: Leistung + Kurbel-Umdrehungen) und Pulsgurt bzw. Uhr mit Puls-Übertragung (Heart Rate 0x180D, Messung 0x2A37).
// Die WebView kann kein Web Bluetooth. Das Modul sucht, verbindet und reicht die Rohbytes der Messungen weiter; ausgewertet wird in
// TypeScript (app/src/lib/sensorParse.ts, mit Tests). Je Art ein Gerät; bricht die Verbindung ab, verbindet Android von selbst neu
// (autoConnect), solange das Gerät gewünscht ist. Rechte fragt die App in JS ab (PermissionsAndroid).
package expo.modules.blesensors

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

private fun uuid16(short: Int): UUID = UUID.fromString(String.format("%08x-0000-1000-8000-00805f9b34fb", short))

private val SERVICE = mapOf("power" to uuid16(0x1818), "hr" to uuid16(0x180D))
private val MEASURE = mapOf("power" to uuid16(0x2A63), "hr" to uuid16(0x2A37))
private val CCCD = uuid16(0x2902)
private const val SCAN_MS = 15000L
private const val RETRY_MS = 2000L

@SuppressLint("MissingPermission")
class BleSensorsModule : Module() {
  private val ctx: Context get() = appContext.reactContext ?: throw IllegalStateException("kein Kontext")
  private val adapter: BluetoothAdapter? get() = (ctx.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
  private val main = Handler(Looper.getMainLooper())

  /** gewünschtes Gerät je Art (Adresse) – fehlt = nicht (mehr) verbinden */
  private val wanted = HashMap<String, String>()
  private val gatts = HashMap<String, BluetoothGatt>()
  private var scan: ScanCallback? = null
  private val stopScanLater = Runnable { stopScan() }

  private fun has(permission: String) = ctx.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun allowed(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) has(Manifest.permission.BLUETOOTH_SCAN) && has(Manifest.permission.BLUETOOTH_CONNECT)
    else has(Manifest.permission.ACCESS_FINE_LOCATION)

  private fun state(): String {
    if (!ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) return "missing"
    val a = adapter ?: return "missing"
    if (!allowed()) return "denied"
    return if (a.isEnabled) "ok" else "off"
  }

  private fun stopScan() {
    main.removeCallbacks(stopScanLater)
    val cb = scan ?: return
    scan = null
    try {
      adapter?.bluetoothLeScanner?.stopScan(cb)
    } catch (_: Exception) {
    }
    sendEvent("onScan", mapOf("on" to false))
  }

  private fun startScan(kind: String) {
    val service = SERVICE[kind] ?: return
    stopScan()
    if (state() != "ok") return
    val scanner = adapter?.bluetoothLeScanner ?: return
    val cb = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) {
        val d = result.device ?: return
        val own: String? = try { d.name } catch (_: Exception) { null }
        val name = own ?: result.scanRecord?.deviceName ?: ""
        sendEvent("onFound", mapOf("kind" to kind, "id" to d.address, "name" to name, "rssi" to result.rssi))
      }

      override fun onScanFailed(errorCode: Int) {
        stopScan()
      }
    }
    scan = cb
    val filters = listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(service)).build())
    val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
    try {
      scanner.startScan(filters, settings, cb)
      sendEvent("onScan", mapOf("on" to true))
      main.postDelayed(stopScanLater, SCAN_MS)
    } catch (_: Exception) {
      scan = null
    }
  }

  private fun close(kind: String) {
    val g = gatts.remove(kind) ?: return
    try {
      g.disconnect()
      g.close()
    } catch (_: Exception) {
    }
  }

  private fun emitState(kind: String, connected: Boolean, name: String?) {
    sendEvent("onState", mapOf("kind" to kind, "connected" to connected, "name" to (name ?: "")))
  }

  private fun open(kind: String, id: String, auto: Boolean) {
    if (wanted[kind] != id) return
    close(kind)
    val device: BluetoothDevice? = try {
      adapter?.getRemoteDevice(id)
    } catch (_: Exception) {
      null
    }
    if (device == null) {
      emitState(kind, false, null)
      return
    }
    val callback = object : BluetoothGattCallback() {
      override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (newState == BluetoothProfile.STATE_CONNECTED) {
          main.post { try { gatt.discoverServices() } catch (_: Exception) { } }
        } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
          emitState(kind, false, null)
          // Funkloch, Sensor kurz aus: neu aufbauen und Android warten lassen, bis das Gerät wieder da ist
          main.postDelayed({ if (gatts[kind] === gatt) open(kind, id, true) }, RETRY_MS)
        }
      }

      override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        val service = SERVICE[kind]
        val measure = MEASURE[kind]
        val ch = if (service != null && measure != null) gatt.getService(service)?.getCharacteristic(measure) else null
        if (status != BluetoothGatt.GATT_SUCCESS || ch == null) {
          emitState(kind, false, null)
          return
        }
        gatt.setCharacteristicNotification(ch, true)
        val d = ch.getDescriptor(CCCD)
        if (d != null) {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) gatt.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
          else {
            @Suppress("DEPRECATION")
            d.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            @Suppress("DEPRECATION")
            gatt.writeDescriptor(d)
          }
        }
        val name: String? = try { gatt.device.name } catch (_: Exception) { null }
        emitState(kind, true, name)
      }

      // bis Android 12: Wert steht am Merkmal
      @Deprecated("bis Android 12")
      override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) return
        @Suppress("DEPRECATION")
        push(characteristic.value)
      }

      // ab Android 13
      override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
        push(value)
      }

      private fun push(bytes: ByteArray?) {
        if (bytes == null || bytes.isEmpty()) return
        sendEvent("onValue", mapOf("kind" to kind, "bytes" to bytes.map { it.toInt() and 0xff }))
      }
    }
    try {
      gatts[kind] = device.connectGatt(ctx, auto, callback, BluetoothDevice.TRANSPORT_LE)
    } catch (_: Exception) {
      emitState(kind, false, null)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("BleSensors")
    Events("onFound", "onScan", "onState", "onValue")

    /** ok · off (Bluetooth aus) · denied (Recht fehlt) · missing (Gerät kann es nicht) */
    Function("state") { state() }

    /** Geräte der Art suchen (15 s) → onFound je Treffer */
    Function("scan") { kind: String -> main.post { startScan(kind) } }
    Function("stopScan") { main.post { stopScan() } }

    /** verbinden und Messungen abonnieren → onState, onValue */
    Function("connect") { kind: String, id: String ->
      main.post {
        stopScan()
        if (SERVICE.containsKey(kind) && state() == "ok") {
          wanted[kind] = id
          open(kind, id, false)
        } else emitState(kind, false, null)
      }
    }

    Function("disconnect") { kind: String ->
      main.post {
        wanted.remove(kind)
        close(kind)
        emitState(kind, false, null)
      }
    }

    OnDestroy {
      main.removeCallbacksAndMessages(null)
      wanted.clear()
      for (k in gatts.keys.toList()) close(k)
    }
  }
}
