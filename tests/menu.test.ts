import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { editorLinkActions } from '../src/commands';

const published = { isShared: true, deleted: false };
const unpublished = { isShared: false, deleted: false };

test('Markdown right-click offers only actions that apply to the note and saved link', () => {
  assert.deepEqual(editorLinkActions(published, false), ['generate', 'unpublish']);
  assert.deepEqual(editorLinkActions(published, true), ['copy', 'unpublish']);
  assert.deepEqual(editorLinkActions(unpublished, false), []);
  assert.deepEqual(editorLinkActions(unpublished, true), ['remove']);
  assert.deepEqual(editorLinkActions({ ...published, deleted: true }, true), []);
  assert.deepEqual(editorLinkActions(null, true), []);
});
