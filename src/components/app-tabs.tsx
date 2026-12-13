import { NativeTabs } from 'expo-router/native-tabs';

import { Colors } from '@/constants/theme';

const c = Colors.dark;

/** Icônes au trait fin (assets/images/tabIcons) ; noms visibles sous toutes les icônes (Android). */
export default function AppTabs() {
  return (
    <NativeTabs
      backgroundColor={c.background}
      indicatorColor={c.backgroundSelected}
      tintColor={c.text}
      labelStyle={{ default: { color: c.textSecondary }, selected: { color: c.text } }}
      labelVisibilityMode="labeled">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Aujourd’hui</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tabIcons/today.png')} renderingMode="template" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="semaine">
        <NativeTabs.Trigger.Label>Semaine</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tabIcons/week.png')} renderingMode="template" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="seances">
        <NativeTabs.Trigger.Label>Séances</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tabIcons/sessions.png')} renderingMode="template" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="analyse">
        <NativeTabs.Trigger.Label>Analyse</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tabIcons/analysis.png')} renderingMode="template" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="journal">
        <NativeTabs.Trigger.Label>Journal</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon src={require('@/assets/images/tabIcons/journal.png')} renderingMode="template" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
