const { withEntitlementsPlist } = require('expo/config-plugins');

/**
 * Margin only shows notifications it makes itself. expo-notifications also asks
 * for Apple's push entitlement, which a free developer account can't sign, so
 * the app could no longer be installed on your own iPhone.
 */
module.exports = (config) =>
  withEntitlementsPlist(config, (c) => {
    delete c.modResults['aps-environment'];
    return c;
  });
