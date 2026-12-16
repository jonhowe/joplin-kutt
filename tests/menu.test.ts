import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { editorLinkMenuVisible } from '../src/commands';

const published = { isShared: true, deleted: false };

test('editor link actions appear only for a live published note or a stored short URL', () => {
  assert.equal(editorLinkMenuVisible(null, false), false);
  assert.equal(editorLinkMenuVisible({ isShared: false, deleted: false }, false), false);
  assert.equal(editorLinkMenuVisible({ isShared: true, deleted: true }, false), false);
  assert.equal(editorLinkMenuVisible(published, false), true);
  assert.equal(editorLinkMenuVisible({ isShared: false, deleted: false }, true), true);
  assert.equal(editorLinkMenuVisible(null, true), true);
});
