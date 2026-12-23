Pod::Spec.new do |s|
  s.name           = 'MarginHuman'
  s.version        = '1.0.0'
  s.summary        = 'Maia-3 on Core ML for Margin'
  s.description    = 'Expo module that runs the Maia-3 5M policy network, converted to Core ML, and returns its raw move output to JS.'
  s.license        = { :type => 'AGPL-3.0-only' }
  s.author         = 'Margin (module); CSSLab, University of Toronto (model)'
  s.homepage       = 'https://github.com/CSSLab/maia3'
  s.platforms      = { :ios => '26.0' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = 'MarginHumanModule.swift'
  # Compiled ahead of time by scripts/convert.py, so nothing is compiled on the phone.
  s.resource_bundles = { 'MarginHuman' => ['MaiaHuman.mlmodelc'] }
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
