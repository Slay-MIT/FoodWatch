Pod::Spec.new do |s|
  s.name           = 'DishClassifier'
  s.version        = '1.0.0'
  s.summary        = 'On-device dish classifier with Core ML'
  s.description    = 'Names the dish in a meal photo with a bundled Core ML model.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
