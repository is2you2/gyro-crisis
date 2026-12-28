import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initial, startMatch, fire, tick, setCover, spot } from '../src/lib/match.ts';
import { relativeToStop } from '../src/lib/port.ts';

function play(count) {
	const s = initial();
	s.players.forEach((p, i) => (p.active = i < count));
	startMatch(s);
	return s;
}
function advance(s, n) {
	for (let i = 0; i < n; i++) tick(s, 0.05);
}
test('four players share kills but have independent magazines and lives', () => {
	const s = play(4);
	advance(s, 32);
	const point = spot(0, 0, s.elapsed).point;
	point.y += 1.5;
	const aim = (x) => {
		const origin = relativeToStop(0, x, 0);
		origin.y = 1.73;
		return point.clone().sub(origin).normalize().toArray();
	};
	assert.equal(fire(s, 0, aim(0)), 0);
	assert.equal(fire(s, 1, aim(-1.65)), -1);
	assert.deepEqual(
		s.players.map((p) => p.score),
		[100, 0, 0, 0],
	);
	assert.deepEqual(
		s.players.map((p) => p.ammo),
		[11, 11, 12, 12],
	);
	setCover(s, 1, true);
	assert.equal(fire(s, 1, aim(-1.65)), undefined);
	advance(s, 12);
	assert.equal(s.players[1].ammo, 12);
	assert.equal(s.players[0].ammo, 11);
	assert.equal(s.waves, 3);
});
test('invalid and spectator inputs do not consume ammunition', () => {
	const s = play(1);
	tick(s, 0.1);
	for (const d of [null, [], [NaN, 0, -1], [1, 2], ['x', 0, -1], [0, 0, 1]]) fire(s, 0, d);
	fire(s, 1, [0, 0, -1]);
	assert.deepEqual(
		s.players.map((p) => p.ammo),
		[12, 12, 12, 12],
	);
});
test('last shot remains dangerous until impact and only the target can take damage', () => {
	const s = play(2);
	advance(s, 68);
	assert.equal(s.bullet.to, 0);
	s.dead.fill(true);
	advance(s, 16);
	assert.deepEqual(
		s.players.map((p) => p.life),
		[2, 3, 3, 3],
	);
	assert.equal(s.wave, 1);
	s.dead.fill(true);
	tick(s, 0.01);
	assert.equal(s.phase, 'move');
	advance(s, 70);
	assert.equal(s.stage, 1);
});
test('cover after launch works and game over requires all humans down', () => {
	const s = play(2);
	advance(s, 70);
	setCover(s, 0, true);
	advance(s, 14);
	assert.equal(s.players[0].life, 3);
	s.players[0].life = 0;
	tick(s, 0.01);
	assert.equal(s.phase, 'play');
	s.players[1].active = false;
	tick(s, 0.01);
	assert.equal(s.phase, 'over');
});
