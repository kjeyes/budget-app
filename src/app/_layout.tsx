import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider } from 'expo-sqlite';
import { NativeTabs } from 'expo-router/native-tabs';
import { DATABASE_NAME, migrate } from '../lib/db';

/** The app's frame: the on-phone database plus the two tabs at the bottom. */
export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrate}>
      <StatusBar style="dark" />
      <NativeTabs>
        <NativeTabs.Trigger name="index">
          <NativeTabs.Trigger.Label>This Month</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'dollarsign.circle', selected: 'dollarsign.circle.fill' }} />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="trends">
          <NativeTabs.Trigger.Label>Trends</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="chart.bar.xaxis" />
        </NativeTabs.Trigger>
      </NativeTabs>
    </SQLiteProvider>
  );
}
