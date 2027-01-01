import { Ray, Sphere, Vector3 } from 'three';
import { elevation, lanes, relativeToStop, stops, divided, road, enemyTeam, forkStart } from './port.js';
import { ease } from './combat.js';
import { dangerFlight } from './rounds.js';

const squads = [
	['rifle', 'rifle', 'rifle', 'rifle', 'rifle'],
	['rifle', 'rush', 'grenadier', 'sniper', 'rifle'],
	['sniper', 'rush', 'rifle', 'grenadier', 'sniper'],
	['sniper', 'rush', 'grenadier', 'rush', 'rifle'],
	['grenadier', 'rifle', 'sniper', 'rush', 'rush'],
	['rifle', 'rush', 'grenadier', 'rush', 'sniper'],
	['sniper', 'rush', 'rifle', 'grenadier', 'rush'],
	['rush', 'grenadier', 'sniper', 'rush', 'rifle'],
] as const;
export function enemyRole(stage: number, index: number) {
	return squads[stage][index];
}
export const windup = 1.15,
	flight = 0.95,
	fuse = 2.2,
	returnFlight = 0.85;
type Grenade = { from: number; to: number; release: number; returned: number | null };
export const offsets = [0, -1.65, 1.65, 3.15];
export const callsigns = ['P1', 'P2', 'P3', 'P4'];
export const magazineSize = 9;
export const reloadSeconds = 0.3;
export const startingCoins = 2;
const maxLife = 3;
export function player() {
	return {
		active: false,
		used: false,
		name: '',
		life: maxLife,
		coins: startingCoins,
		declined: false,
		ammo: magazineSize,
		score: 0,
		cover: true,
		inverse: true,
		reload: 0,
		posture: 0,
		shots: 0,
		hitsTaken: 0,
	};
}
export type Player = ReturnType<typeof player>;
export type Phase = 'ready' | 'play' | 'move' | 'clear' | 'over';
export function initial() {
	const players = callsigns.map(player);
	players[0].active = players[0].used = true;
	return {
		phase: 'ready' as Phase,
		round: 0,
		stage: 0,
		teams: [0, 1, 0, 1],
		wave: 0,
		waves: 1,
		elapsed: 0,
		move: 0,
		timer: 45,
		attack: 4,
		attacker: -1,
		victim: 0,
		grenade: null as Grenade | null,
		nextThrow: 2,
		bullet: null as null | { from: number; to: number; impact: number },
		players,
		dead: [false, false, false, false, false],
		duck: [0, 0, 0, 0, 0],
	};
}
export type Match = ReturnType<typeof initial>;
export function spot(stage: number, i: number, elapsed: number) {
	const [x, d, delay] = lanes[stage][i];
	const entry = ease((elapsed - delay) / 0.78);
	const distance = d + 0.9 + 2.45 * (1 - entry);
	const rush = enemyRole(stage, i) === 'rush';
	const step = rush ? Math.sin(Math.max(0, elapsed - delay - 0.78) * 3) * 0.72 : 0;
	const lateral = x + step + (1 - entry) * (i % 2 ? 1 : -1) * 0.83;
	const point = relativeToStop(stage, lateral + road(stage, enemyTeam(stage, i)), -distance);
	point.y = elevation(stage, i);
	return { point, distance, lateral };
}
export function locationX(s: Match, i: number) {
	return road(s.stage, s.teams[i]) + offsets[i];
}
export function sameRoute(s: Match, i: number, k: number) {
	return !divided(s.stage) || s.teams[i] === enemyTeam(s.stage, k);
}
function assignTeams(s: Match) {
	const order = [0, 1, 2, 3].sort((a, b) => Number(alive(s, b)) - Number(alive(s, a)));
	order.forEach((slot, index) => (s.teams[slot] = index % 2));
}
export function startMatch(s: Match) {
	const players = s.players.map((p) => ({
		...player(),
		active: p.active,
		used: p.active,
		name: p.name,
		inverse: p.inverse,
	}));
	Object.assign(s, initial(), { players, round: s.round + 1 });
	enter(s);
}
function enter(s: Match) {
	s.waves = 1 + Math.floor(s.players.filter((p) => p.active && p.life).length / 2);
	s.wave = 0;
	s.timer = 45;
	s.move = 0;
	for (const p of s.players) {
		p.ammo = magazineSize;
		p.reload = 0;
		p.posture = Number(p.inverse);
		p.cover = p.inverse;
	}
	deploy(s);
}
function deploy(s: Match) {
	s.dead.fill(false);
	s.duck.fill(0);
	s.elapsed = 0;
	s.grenade = null;
	s.nextThrow = 2;
	s.attack = 4;
	s.attacker = -1;
	s.bullet = null;
	s.phase = 'play';
}
export function alive(s: Match, i: number) {
	return s.players[i]?.active && s.players[i].life > 0;
}
export function setCover(s: Match, i: number, cover: boolean) {
	if (!alive(s, i) || s.phase !== 'play') return;
	const p = s.players[i];
	p.cover = cover;
	if (!cover) p.reload = 0;
}
// Only the host accepts aim directions. The origin, target and damage are reconstructed locally.
export function fire(s: Match, i: number, direction: unknown) {
	const p = s.players[i];
	if (!alive(s, i) || s.phase !== 'play' || p.cover || p.posture > 0.32 || !p.ammo || !s.elapsed) return;
	if (!Array.isArray(direction) || direction.length !== 3 || !direction.every(Number.isFinite)) return;
	const aim = new Vector3().fromArray(direction);
	if (Math.abs(aim.length() - 1) > 0.01) return;
	const yaw = stops[s.stage].yaw;
	if (aim.dot(new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))) < 0.18) return;
	const origin = relativeToStop(s.stage, locationX(s, i), 0);
	origin.y = 1.73;
	p.ammo--;
	p.shots++;
	const ray = new Ray(origin, aim.normalize());
	const forward = -aim.x * Math.sin(yaw) - aim.z * Math.cos(yaw);
	const body = new Sphere(new Vector3(), 0.16);
	const hit = new Vector3();
	let best = Infinity,
		chosen = -1;
	for (let k = 0; k < 5; k++) {
		const [, depth, delay] = lanes[s.stage][k];
		if (!sameRoute(s, i, k) || s.dead[k] || s.elapsed < delay) continue;
		const { point } = spot(s.stage, k, s.elapsed);
		for (const y of [1.1, 1.34, 1.6, 1.73]) {
			body.center.copy(point);
			body.center.y += y - 0.8 * s.duck[k];
			if (!ray.intersectSphere(body, hit)) continue;
			// Test the actual line of fire at the front of the enemy's cover.
			if (origin.y + (aim.y * depth) / forward < 0.92 + point.y) continue;
			const distance = origin.distanceToSquared(hit);
			if (distance < best) {
				best = distance;
				chosen = k;
			}
		}
	}
	if (chosen >= 0) {
		s.dead[chosen] = true;
		p.score += 100;
		if (s.grenade?.from === chosen && s.elapsed < s.grenade.release) {
			s.grenade = null;
			s.attack = s.elapsed + 2;
		}
		if (s.attacker === chosen) {
			s.attacker = -1;
			s.attack = s.elapsed + 3;
		}
	}
	return chosen;
}
export function throwBack(s: Match, i: number) {
	const g = s.grenade;
	if (
		!g ||
		g.to !== i ||
		g.returned !== null ||
		!alive(s, i) ||
		!s.players[i].cover ||
		s.phase !== 'play'
	)
		return false;
	const age = s.elapsed - g.release;
	if (age < flight || age >= flight + fuse) return false;
	g.returned = s.elapsed;
	return true;
}
function updateGrenade(s: Match) {
	const g = s.grenade;
	if (!g) return;
	if (g.returned !== null) {
		if (s.elapsed < g.returned + returnFlight) return;
		if (!s.dead[g.from]) {
			s.dead[g.from] = true;
			s.players[g.to].score += 100;
		}
	} else {
		if ((s.elapsed < g.release && s.dead[g.from]) || !alive(s, g.to)) {
			s.grenade = null;
			return;
		}
		if (s.elapsed < g.release + flight + fuse) return;
		s.players[g.to].life--;
		s.players[g.to].hitsTaken++;
	}
	s.grenade = null;
}
export function awaitingContinue(s: Match) {
	return (
		s.phase === 'play' &&
		!s.players.some((p) => p.active && p.life) &&
		s.players.some((p) => p.active && p.coins && !p.declined)
	);
}
export function chooseContinue(s: Match, i: number, accept: boolean) {
	const p = s.players[i];
	if ((s.phase !== 'play' && s.phase !== 'move') || !p?.active || p.life || !p.coins) return false;
	if (!accept) {
		p.declined = true;
		return true;
	}
	p.coins--;
	p.declined = false;
	p.life = maxLife;
	p.ammo = magazineSize;
	p.reload = 0;
	p.cover = p.inverse;
	p.posture = Number(p.cover);
	return true;
}
function targetFor(s: Match, enemy: number) {
	for (let n = 0; n < 4; n++) {
		const i = (s.victim + n) % 4;
		if (alive(s, i) && sameRoute(s, i, enemy)) return i;
	}
	return -1;
}
export function tick(s: Match, dt: number) {
	if (awaitingContinue(s)) return;
	if (s.phase === 'move') {
		s.move += dt;
		if (s.move > (s.stage === stops.length - 1 ? 1.65 : 3.25)) {
			if (s.stage === stops.length - 1) s.phase = 'clear';
			else {
				s.stage++;
				enter(s);
			}
		}
		return;
	}
	if (s.phase !== 'play') return;
	s.elapsed += dt;
	s.timer -= dt;
	for (const p of s.players) {
		if (!p.active || !p.life) continue;
		p.posture = Math.min(1, Math.max(0, p.posture + dt * (p.cover ? 4.75 : -4.2)));
		if (p.cover && p.ammo < magazineSize && (p.reload += dt) >= reloadSeconds) {
			p.ammo = magazineSize;
			p.reload = 0;
		}
		if (s.timer <= 0) p.life--;
	}
	if (s.timer <= 0) s.timer = 30;
	if (s.bullet && s.elapsed >= s.bullet.impact) {
		const p = s.players[s.bullet.to];
		if (p.active && p.life && !p.cover) {
			p.life--;
			p.hitsTaken++;
		}
		s.bullet = null;
	}
	updateGrenade(s);
	if (!s.players.some((p) => p.active && p.life)) {
		if (awaitingContinue(s)) return;
		s.phase = 'over';
		s.grenade = null;
		s.bullet = null;
		return;
	}
	// Empty routes are bypassed without awarding AI kills.
	if (!s.bullet && !s.grenade && s.dead.every((dead, k) => dead || targetFor(s, k) < 0)) {
		if (s.wave + 1 < s.waves) {
			s.wave++;
			deploy(s);
			return;
		}
		if (s.stage === forkStart - 1) assignTeams(s);
		s.phase = 'move';
		s.move = 0;
		return;
	}
	for (let i = 0; i < 5; i++) {
		const age = s.elapsed - lanes[s.stage][i][2],
			cycle = (age + i * 0.79) % 4.7;
		const role = enemyRole(s.stage, i);
		const retreat =
			!s.dead[i] &&
			i !== s.attacker &&
			age > 1 &&
			cycle > (role === 'sniper' ? 2.35 : role === 'rush' ? 3.9 : 3.1) &&
			cycle < 4.35 &&
			!(s.grenade?.from === i && s.elapsed < s.grenade.release + 0.5);
		s.duck[i] = Math.max(0, Math.min(1, s.duck[i] + dt * (retreat ? 3.9 : -3.25)));
	}
	if (s.bullet || s.grenade) return;
	if (s.attacker < 0 && s.elapsed >= s.nextThrow) {
		const from = s.dead.findIndex(
			(dead, i) =>
				!dead &&
				targetFor(s, i) >= 0 &&
				enemyRole(s.stage, i) === 'grenadier' &&
				s.elapsed >= lanes[s.stage][i][2] + 0.78,
		);
		if (from >= 0) {
			s.victim = targetFor(s, from);
			const release = s.elapsed + windup;
			s.grenade = { from, to: s.victim, release, returned: null };
			s.victim = (s.victim + 1) % 4;
			s.nextThrow = release + 9;
			s.attack = release + flight + fuse + 1.7;
			return;
		}
	}

	if (s.attacker >= 0 && (s.dead[s.attacker] || !alive(s, s.victim))) {
		s.attacker = -1;
		s.attack = s.elapsed + 1.6;
	}
	if (s.attacker < 0 && s.elapsed >= s.attack - dangerFlight - 0.65) {
		const ready = (i: number) =>
			!s.dead[i] &&
			enemyRole(s.stage, i) !== 'grenadier' &&
			s.duck[i] < 0.76 &&
			s.elapsed > lanes[s.stage][i][2] + 0.78;
		// Rotate between occupied routes, then prefer a marksman on that route.
		for (let n = 0; n < 4; n++) {
			const i = (s.victim + n) % 4;
			if (!alive(s, i)) continue;
			const available = (k: number) => ready(k) && sameRoute(s, i, k);
			s.attacker = s.dead.findIndex((_, k) => available(k) && enemyRole(s.stage, k) === 'sniper');
			if (s.attacker < 0) s.attacker = s.dead.findIndex((_, k) => available(k));
			if (s.attacker >= 0) {
				s.victim = i;
				break;
			}
		}
	}
	if (s.attacker >= 0 && s.elapsed >= s.attack - dangerFlight) {
		s.bullet = { from: s.attacker, to: s.victim, impact: s.elapsed + dangerFlight };
		s.attacker = -1;
		s.victim = (s.victim + 1) % 4;
		s.attack = s.elapsed + dangerFlight + Math.max(1.4, 2.8 - s.stage * 0.32);
	}
}
