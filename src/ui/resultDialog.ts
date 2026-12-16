import type { JoplinApi } from '../joplin';
import type { LinkRecord } from '../types';
import { createDialog } from './dialog';

export async function createResultDialog(api: Pick<JoplinApi, 'dialogs' | 'clipboard'>) {
  const show = await createDialog(api.dialogs, 'kutt-result', [
    { id: 'copy', title: 'Copy short URL' }, { id: 'cancel', title: 'Close' },
  ]);
  return async (title: string, record: LinkRecord): Promise<void> => {
    const choice = await show('Kutt', [['Note', title], ['Public URL', record.publicUrl], ['Short URL', record.shortUrl]]);
    if (choice === 'copy') await api.clipboard.writeText(record.shortUrl);
  };
}
