import { getHomepageSettings } from '@/lib/homepage-settings';
import ThemePicker from './ThemePicker';

export const dynamic = 'force-dynamic';

export default async function ThemePage() {
  const settings = await getHomepageSettings();
  return <ThemePicker initial={settings.active_theme === 'winter' ? 'winter' : 'default'} />;
}
