import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	initial,
	chooseContinue,
	awaitingContinue,
	startingCoins,
	startMatch,
	fire,
	tick,
	setCover,
	spot,
	throwBack,
	enemyRole,
} from '../src/lib/match.ts';
import { relativeToStop, stops, lanes } from '../src/lib/port.ts';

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
	advance(s, 72);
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
	advance(s, 72);
	assert.equal(s.bullet.to, 0);
	assert.ok(Math.abs(s.bullet.impact - s.elapsed - 0.45) < 0.001);
	setCover(s, 0, true);
	advance(s, 14);
	assert.equal(s.players[0].life, 3);
	s.players[0].life = 0;
	tick(s, 0.01);
	assert.equal(s.phase, 'play');
	assert.equal(chooseContinue(s, 0, false), true);
	s.players[1].active = false;
	tick(s, 0.01);
	assert.equal(s.phase, 'over');
});
test('a near miss consumes a round without snapping to the enemy', () => {
	const s = play(1);
	advance(s, 32);
	const origin = relativeToStop(0, 0, 0);
	origin.y = 1.73;
	const target = spot(0, 0, s.elapsed).point;
	target.y += 1.34;
	const direction = target.sub(origin);
	const miss = direction.clone();
	miss.x += 0.25;
	assert.equal(fire(s, 0, miss.normalize().toArray()), -1);
	assert.equal(s.players[0].ammo, 11);
	assert.equal(s.players[0].score, 0);
	assert.equal(fire(s, 0, direction.normalize().toArray()), 0);
});
function grenadierMatch() {
	const s = play(2);
	s.stage = 1;
	advance(s, 44);
	assert.equal(s.grenade.from, 2);
	assert.equal(s.grenade.to, 0);
	return s;
}
test('only the covered target can return a landed grenade, even with an empty magazine', () => {
	const s = grenadierMatch();
	setCover(s, 0, true);
	assert.equal(throwBack(s, 0), false);
	advance(s, 40);
	setCover(s, 0, false);
	assert.equal(throwBack(s, 0), false);
	setCover(s, 1, true);
	assert.equal(throwBack(s, 1), false);
	setCover(s, 0, true);
	s.players[0].ammo = 0;
	assert.equal(throwBack(s, 0), true);
	assert.equal(throwBack(s, 0), false);
	advance(s, 18);
	assert.equal(s.grenade, null);
	assert.equal(s.players[0].life, 3);
	assert.equal(s.players[0].score, 100);
	assert.equal(s.dead[2], true);
});
test('killing a grenadier interrupts the windup but not an airborne grenade', () => {
	const s = grenadierMatch();
	const origin = relativeToStop(1, 0, 0);
	origin.y = 1.73;
	const target = spot(1, 2, s.elapsed).point;
	target.y += 1.34;
	assert.equal(fire(s, 0, target.sub(origin).normalize().toArray()), 2);
	assert.equal(s.grenade, null);
	const after = grenadierMatch();
	advance(after, 24);
	after.dead.fill(true);
	setCover(after, 0, true);
	advance(after, 50);
	assert.equal(after.wave, 0);
	advance(after, 10);
	assert.equal(after.wave, 1);
	assert.deepEqual(
		after.players.slice(0, 2).map((p) => p.life),
		[2, 3],
	);
});
test('all five sectors have playable lanes and transition to mission clear', () => {
	const s = play(1);
	assert.equal(stops.length, 5);
	for (let stage = 0; stage < stops.length; stage++) {
		assert.equal(s.stage, stage);
		assert.equal(lanes[stage].length, 5);
		advance(s, 45);
		for (const i of [0, 3, 1, 2, 4]) {
			for (let n = 0; n < 50 && s.duck[i] > 0.5; n++) tick(s, 0.05);
			assert.ok(enemyRole(stage, i));
			const origin = relativeToStop(stage, 0, 0);
			origin.y = 1.73;
			const target = spot(stage, i, s.elapsed).point;
			target.y += 1.73 - 0.8 * s.duck[i];
			assert.equal(fire(s, 0, target.sub(origin).normalize().toArray()), i);
		}
		advance(s, 70);
	}
	assert.equal(s.phase, 'clear');
	assert.equal(s.players[0].score, 2500);
});
test('solo death pauses the encounter, spends exactly one coin per revival and preserves progress', () => {
	const s = play(1),
		p = s.players[0];
	p.score = 200;
	s.dead[0] = s.dead[1] = true;
	for (let coins = startingCoins; coins > 0; coins--) {
		p.life = 1;
		p.ammo = 0;
		s.timer = 0.01;
		tick(s, 0.05);
		assert.equal(awaitingContinue(s), true);
		const frozen = structuredClone(s);
		advance(s, 200);
		assert.deepEqual(s, frozen);
		assert.equal(chooseContinue(s, 0, true), true);
		assert.equal(chooseContinue(s, 0, true), false);
		assert.equal(p.coins, coins - 1);
		assert.equal(p.life, 3);
		assert.equal(p.ammo, 12);
		assert.equal(p.score, 200);
		assert.equal(s.dead[1], true);
	}
	p.life = 1;
	s.timer = 0.01;
	tick(s, 0.05);
	assert.equal(s.phase, 'over');
	assert.equal(chooseContinue(s, 0, true), false);
	startMatch(s);
	assert.equal(s.players[0].coins, startingCoins);
});
test('declining alone ends the game, while teammates can keep fighting and spectators can rejoin', () => {
	const s = play(2);
	s.players[0].life = 0;
	assert.equal(chooseContinue(s, 0, false), true);
	tick(s, 0.1);
	assert.equal(s.elapsed, 0.1);
	assert.equal(chooseContinue(s, 0, true), true);
	s.players[0].life = s.players[1].life = 0;
	assert.equal(chooseContinue(s, 1, false), true);
	tick(s, 0.1);
	assert.equal(awaitingContinue(s), true);
	assert.equal(chooseContinue(s, 0, false), true);
	tick(s, 0.1);
	assert.equal(s.phase, 'over');
});
