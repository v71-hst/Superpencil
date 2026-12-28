// Rename many (src/model/rename.ts). No browser. Usage: node rename-unit.mjs
import { checker, load } from './bundle.mjs';
const { readingOrder, renamed, suggestPattern } = await load('model/rename.ts');
const { ok, same, done } = checker();
const b = (key, x, y, w = 80, h = 80) => ({ key, name: key, x, y, w, h });
const keys = l => l.map(o => o.key).join('');

ok('a grid is read left to right, then down', keys(readingOrder([b('d', 0, 100), b('b', 100, 0), b('a', 0, 0), b('c', 200, 0), b('e', 100, 100)])) === 'abcde');
ok('a slightly crooked row is still one row', keys(readingOrder([b('b', 100, -9), b('c', 200, 6), b('a', 0, 0)])) === 'abc');
ok('a small layer centred on a row belongs to it', keys(readingOrder([b('c', 200, 0), b('b', 100, 30, 20, 20), b('a', 0, 0)])) === 'abc');
ok('a column is read down', keys(readingOrder([b('b', 40, 100), b('c', 0, 200), b('a', 90, 0)])) === 'abc');
ok('layers on top of each other all get a place', readingOrder([b('a', 0, 0), b('b', 0, 0), b('c', 0, 0)]).length === 3);
ok('lines without a height do not hang', readingOrder([b('a', 0, 0, 10, 0), b('b', 20, 0, 10, 0)]).length === 2);
ok('# counts', same(renamed(['x', 'y', 'z'], 'Slot #'), ['Slot 1', 'Slot 2', 'Slot 3']));
ok('## pads, and the start is free', same(renamed(['x', 'y'], 'Slot_##', 9), ['Slot_09', 'Slot_10']));
ok('{name} is the old name', same(renamed(['Coin', 'Gem'], 'Icon {name}'), ['Icon Coin', 'Icon Gem']));
ok('a # in an old name is left alone', same(renamed(['No #7'], '{name} #', 3), ['No #7 3']));
ok('an old name with $ signs is left alone', same(renamed(["$& $'"], '{name}!'), ["$& $'!"]));
ok('numbers can start below zero', same(renamed(['a', 'b'], '#', -1), ['-1', '0']));
ok('a shared name is offered with a number', suggestPattern(['Slot 3', 'slot 12', 'Slot']) === 'Slot #', suggestPattern(['Slot 3', 'slot 12', 'Slot']));
ok('different names get a neutral one', suggestPattern(['Coin', 'Gem']) === 'Layer #');
ok('names that are only numbers do too', suggestPattern(['1', '2']) === 'Layer #');
done();
