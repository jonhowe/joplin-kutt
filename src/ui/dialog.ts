import type { DialogsApi } from '../joplin';
import { escapeHtml } from '../utils/html';

const style = `<style>
  body {
    background: var(--joplin-background-color);
    color: var(--joplin-color);
    font-family: var(--joplin-font-family);
    font-size: var(--joplin-font-size);
    margin: 16px;
    width: 34em;
  }
  p, p + dl { max-width: 30em; }
  p + dl { padding-bottom: 1em; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: .65em 1em; }
  dt { font-weight: bold; }
  dd { margin: 0; min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
</style>`;

export async function createDialog(dialogs: DialogsApi, id: string, buttons: { id: string; title: string }[]) {
  const handle = await dialogs.create(id);
  await dialogs.setFitToContent(handle, true);
  await dialogs.setButtons(handle, buttons);
  let open = false;
  return async (heading: string, rows: [string, string | number][], description?: string): Promise<string | undefined> => {
    if (open) return;
    open = true;
    try {
      const fields = rows.map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(String(value))}</dd>`).join('');
      const intro = description ? `<p>${escapeHtml(description)}</p>` : '';
      await dialogs.setHtml(handle, `${style}<h2>${escapeHtml(heading)}</h2>${intro}${fields ? `<dl>${fields}</dl>` : ''}`);
      return (await dialogs.open(handle)).id;
    } finally { open = false; }
  };
}
