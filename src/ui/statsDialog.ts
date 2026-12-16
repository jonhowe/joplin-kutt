import type { DialogsApi } from '../joplin';
import type { KuttStats } from '../services/kutt';
import { createDialog } from './dialog';

export async function createStatsDialog(dialogs: DialogsApi) {
  const show = await createDialog(dialogs, 'kutt-stats', [{ id: 'cancel', title: 'Close' }]);
  return async (stats: KuttStats): Promise<void> => {
    await show('Kutt link statistics', [
      ['Short URL', stats.link], ['Target', stats.target], ['Total visits', stats.visit_count],
      ['Last day', stats.lastDayViews], ['Last week', stats.lastWeekViews],
      ['Last month', stats.lastMonthViews], ['Last year', stats.lastYearViews],
    ]);
  };
}
