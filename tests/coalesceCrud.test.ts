import { describe, it, expect } from './harness';
import { coalesceCrud, QueuedChange } from '../lib/sync/coalesceCrud';

const c = (table: string, op: string, id: string): QueuedChange => ({ table, op, id });
const ids = (list: QueuedChange[]) => list.map((e) => `${e.table}:${e.op}:${e.id}`);

describe('coalesceCrud -- one upload per changed row', () => {
  it('collapses hundreds of saves to one note into one upload', () => {
    const queue = Array.from({ length: 500 }, () => c('notes', 'PATCH', 'n1'));
    expect(ids(coalesceCrud(queue))).toEqual(['notes:PATCH:n1']);
  });

  it('keeps the LAST change of each row', () => {
    expect(ids(coalesceCrud([c('notes', 'PUT', 'n1'), c('notes', 'PATCH', 'n1')]))).toEqual(['notes:PATCH:n1']);
  });

  it('turns create-then-delete into just the delete', () => {
    expect(ids(coalesceCrud([c('notes', 'PUT', 'n1'), c('notes', 'PATCH', 'n1'), c('notes', 'DELETE', 'n1')]))).toEqual([
      'notes:DELETE:n1',
    ]);
  });

  it('turns delete-then-recreate into one upsert', () => {
    expect(ids(coalesceCrud([c('notes', 'DELETE', 'n1'), c('notes', 'PUT', 'n1')]))).toEqual(['notes:PUT:n1']);
  });

  it('keeps different rows apart, in the order they first changed', () => {
    const queue = [c('notes', 'PATCH', 'a'), c('notes', 'PATCH', 'b'), c('notes', 'PATCH', 'a'), c('notes', 'PATCH', 'c')];
    expect(ids(coalesceCrud(queue))).toEqual(['notes:PATCH:a', 'notes:PATCH:b', 'notes:PATCH:c']);
  });
});

describe('coalesceCrud -- order the server foreign keys accept', () => {
  it('uploads folders before notes before settings, deletes last', () => {
    const queue = [
      c('user_settings', 'PUT', 's1'),
      c('notes', 'DELETE', 'gone'),
      c('notes', 'PATCH', 'n1'),
      c('folders', 'DELETE', 'oldFolder'),
      c('folders', 'PUT', 'f1'),
    ];
    expect(ids(coalesceCrud(queue))).toEqual([
      'folders:PUT:f1',
      'notes:PATCH:n1',
      'user_settings:PUT:s1',
      'notes:DELETE:gone',
      'folders:DELETE:oldFolder',
    ]);
  });

  it('puts a folder before the note moved into it, even when the note changed first', () => {
    const queue = [c('notes', 'PUT', 'n1'), c('folders', 'PUT', 'f1'), c('notes', 'PATCH', 'n1')];
    expect(ids(coalesceCrud(queue))).toEqual(['folders:PUT:f1', 'notes:PATCH:n1']);
  });

  it('uploads a parent folder before a child created earlier than it', () => {
    const queue = [c('folders', 'PUT', 'child'), c('folders', 'PUT', 'parent'), c('folders', 'PATCH', 'child')];
    const depth = new Map([
      ['child', 1],
      ['parent', 0],
    ]);
    expect(ids(coalesceCrud(queue, depth))).toEqual(['folders:PUT:parent', 'folders:PATCH:child']);
  });

  it('keeps queue order among folders at the same depth', () => {
    const queue = [c('folders', 'PUT', 'b'), c('folders', 'PUT', 'a')];
    expect(ids(coalesceCrud(queue, new Map([['a', 0], ['b', 0]])))).toEqual(['folders:PUT:b', 'folders:PUT:a']);
  });

  it('lets a table with no upload handler through, at the end', () => {
    const queue = [c('mystery', 'PUT', 'x'), c('notes', 'PATCH', 'n1')];
    expect(ids(coalesceCrud(queue))).toEqual(['notes:PATCH:n1', 'mystery:PUT:x']);
  });

  it('returns nothing for an empty batch', () => {
    expect(coalesceCrud([]).length).toBe(0);
  });
});
