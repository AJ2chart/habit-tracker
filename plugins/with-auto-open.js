// Config plugin « Ouverture automatique » : ajoute au manifest Android les permissions, le service
// et les receivers du module natif (modules/aube-auto-open). Le dossier android/ est régénéré à
// chaque `expo prebuild --clean` : tout passe par ici, jamais à la main.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const PKG = 'expo.modules.aubeautoopen';

const PERMISSIONS = [
  'android.permission.RECEIVE_BOOT_COMPLETED', // replanifier après un redémarrage
  'android.permission.FOREGROUND_SERVICE', // service de surveillance (Android 9+)
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE', // son type « specialUse » (Android 14+)
  'android.permission.SCHEDULE_EXACT_ALARM', // alarmes exactes, accordées par l'utilisateur (Android 12+)
  'android.permission.SYSTEM_ALERT_WINDOW', // « Afficher par-dessus les autres applis » : lancement depuis l'arrière-plan
  'android.permission.POST_NOTIFICATIONS', // notification du service (Android 13+)
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', // ouvrir directement la demande « ignorer l'optimisation »
];

/** Remplace (ou ajoute) un élément identifié par android:name, pour que le plugin puisse tourner plusieurs fois. */
function upsert(list, item) {
  const name = item.$['android:name'];
  const i = list.findIndex((x) => x.$?.['android:name'] === name);
  if (i >= 0) list[i] = item;
  else list.push(item);
}

const action = (name) => ({ $: { 'android:name': name } });

module.exports = function withAutoOpen(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    // Sans doublon : le modèle d'Expo déclare déjà certaines permissions (ex. SYSTEM_ALERT_WINDOW).
    const existing = new Set((manifest.manifest['uses-permission'] ?? []).map((x) => x.$['android:name']));
    for (const p of PERMISSIONS) if (!existing.has(p)) AndroidConfig.Permissions.addPermission(manifest, p);

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    app.service = app.service ?? [];
    app.receiver = app.receiver ?? [];

    upsert(app.service, {
      $: {
        'android:name': `${PKG}.WatchService`,
        'android:exported': 'false',
        'android:foregroundServiceType': 'specialUse',
      },
      // Android 14+ demande de décrire l'usage spécial (lu par Google Play ; ici, simple description).
      property: [
        {
          $: {
            'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
            'android:value': 'Surveille le déverrouillage pendant les plages des routines pour ouvrir la routine en attente.',
          },
        },
      ],
    });

    upsert(app.receiver, { $: { 'android:name': `${PKG}.AlarmReceiver`, 'android:exported': 'false' } });

    upsert(app.receiver, {
      // Exporté pour recevoir les broadcasts système (protégés : seul Android peut les envoyer).
      $: { 'android:name': `${PKG}.BootReceiver`, 'android:exported': 'true' },
      'intent-filter': [
        {
          action: [
            action('android.intent.action.BOOT_COMPLETED'),
            action('android.intent.action.MY_PACKAGE_REPLACED'),
            action('android.intent.action.TIME_SET'),
            action('android.intent.action.TIMEZONE_CHANGED'),
            action('android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED'),
          ],
        },
      ],
    });

    return cfg;
  });
};
