// app.json holds the config; this only adds what depends on the build's environment.
module.exports = ({ config }) => {
  const supabase = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
  // A development build talking to a local Supabase over plain HTTP needs local networking allowed.
  // Release builds use the hosted project over HTTPS and keep App Transport Security as it is.
  if (/^http:\/\/(127\.0\.0\.1|localhost|192\.168\.)/.test(supabase)) {
    config.ios = { ...config.ios, infoPlist: { ...config.ios?.infoPlist, NSAppTransportSecurity: { NSAllowsLocalNetworking: true } } };
  }
  return config;
};
