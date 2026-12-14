Pod::Spec.new do |s|
  s.name           = 'LiveEnd'
  s.version        = '0.1.0'
  s.summary        = 'Alle Live-Aktivitäten der App beenden (auch verwaiste aus einem früheren App-Prozess)'
  s.author         = 'TREKKING'
  s.homepage       = 'https://trek-king.pages.dev'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,m,swift}'
end
