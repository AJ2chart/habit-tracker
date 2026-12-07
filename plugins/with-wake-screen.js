// Config plugin de l'écran plein au réveil (module local modules/aube-wake).
// Ajoute au manifeste Android de l'appli l'autorisation des notifications plein écran ; l'écran, le réveil
// et la reprise après redémarrage sont déclarés dans le manifeste du module, fusionné à la compilation.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const PERMISSIONS = ['android.permission.USE_FULL_SCREEN_INTENT', 'android.permission.RECEIVE_BOOT_COMPLETED'];

module.exports = function withWakeScreen(config) {
  return withAndroidManifest(config, (cfg) => {
    AndroidConfig.Permissions.ensurePermissions(cfg.modResults, PERMISSIONS);
    return cfg;
  });
};
