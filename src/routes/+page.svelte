<script lang="ts">
	import type { EventMessage, SensorOptions } from '../../works/remote-play-sdk.js';
	import { Party, type Role } from '#lib/party.js';
	import type { ConnectionState } from '#lib/session.js';
	import {
		initial,
		chooseContinue,
		awaitingContinue,
		startingCoins,
		magazineSize,
		reloadSeconds,
		fire,
		enemyRole,
		throwBack,
		flight,
		fuse,
		windup,
		returnFlight,
		tick,
		startMatch,
		setCover,
		offsets,
		locationX,
		sameRoute,
		spot,
		type Match,
	} from '#lib/match.js';
	import { onMount } from 'svelte';
	import { Quaternion, Euler, Vector3, Vector2, Raycaster } from 'three';
	import { dangerFlight } from '#lib/rounds.js';
	import { effects } from '#lib/audio.js';
	import { ease, motion } from '#lib/combat.js';
	import {
		elevation,
		lanes,
		stops,
		relativeToStop,
		squadCover,
		divided,
		road,
		forkStart,
		mergeStage,
	} from '#lib/port.js';
	import { harbor } from '#lib/harbor.js';
	let canvas: HTMLCanvasElement, game: ReturnType<typeof harbor>;
	let phase = $state('ready'),
		stage = $state(0),
		life = $state(3),
		ammo = $state(magazineSize),
		score = $state(0);
	let timer = $state(45),
		covered = $state(false),
		inverse = $state(true),
		routeText = $state(''),
		routeName = $state(''),
		gain = $state(2.5);
	let dangerX = $state(50),
		dangerY = $state(30),
		hit = $state(false),
		flash = $state(false),
		gyro = $state(false);
	let cx = $state(50),
		cy = $state(50);
	const zones = [
		'크레인 진입로',
		'컨테이너 야적장',
		'03 창고',
		'동부 하역장',
		'북측 수송 게이트',
		'방파제 입구',
		'부두 방어선',
		'중앙 선착장',
	];
	let elapsed = 0,
		move = 0,
		last = 0,
		lastStep = 0;
	let threatened = $state(false),
		attacker = $state(-1),
		reload = $state(0),
		posture = $state(0);
	let confirmed = $state(false),
		confirmTime = 0;
	let recoil = 0,
		shock = 0,
		sound: ReturnType<typeof effects> | undefined;
	let touch = false,
		dragX = 0,
		dragY = 0,
		held = new Set<number>();
	const rad = Math.PI / 180,
		pose = new Quaternion(),
		origin = new Quaternion(),
		relative = new Quaternion();
	let sample = false,
		calibrated = false;
	function center() {
		origin.copy(pose).invert();
		calibrated = sample;
		dragX = dragY = 0;
	}
	function sensor(
		e: Pick<DeviceOrientationEvent, 'alpha' | 'beta' | 'gamma'>,
		angle = screen.orientation?.angle || 0,
	) {
		if (e.beta == null || e.gamma == null) return;
		pose
			.setFromEuler(new Euler(e.beta * rad, (e.alpha ?? 0) * rad, -e.gamma * rad, 'YXZ'))
			.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2))
			.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -angle * rad));
		sample = true;
		if (!calibrated) center();
		gyro = true;
	}
	let audio: AudioContext | undefined;
	function tone(freq: number) {
		if (!audio) return;
		const o = audio.createOscillator(),
			v = audio.createGain(),
			t = audio.currentTime;
		o.type = 'triangle';
		o.frequency.value = freq;
		o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
		v.gain.value = 0.32;
		v.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
		o.connect(v).connect(audio.destination);
		o.start();
		o.stop(t + 0.18);
	}
	function localSensor(e: DeviceOrientationEvent) {
		if (!document.hidden) sensor(e);
	}
	let stream: SensorOptions | undefined;
	let lastMotion: number | undefined;
	let tiltStarted = false;
	let sensorAttempt = 0;
	function resetTilt() {
		gyro = sample = calibrated = false;
		lastMotion = undefined;
	}
	function parentSensor(e: EventMessage) {
		if (!stream || document.hidden) return;
		if (e.type === 'sensor-status') {
			if (['denied', 'unsupported', 'stopped'].includes(e.status)) {
				stream = undefined;
				resetTilt();
			}
			return;
		}
		if (e.type === 'sensor-orientation' && stream.orientation) sensor(e, e.screenAngle);
		if (e.type !== 'sensor-motion' || !stream.motion) return;
		const rate = e.rotationRate;
		if (
			!rate ||
			[rate.alpha, rate.beta, rate.gamma].every((v) => v == null) ||
			!Number.isFinite(e.timestamp)
		)
			return;
		const dt = (e.timestamp - (lastMotion ?? e.timestamp)) / 1000;
		lastMotion = e.timestamp;
		if (dt <= 0 || dt > 0.2) {
			pose.identity();
			calibrated = false;
		} else {
			// Device rotation rates are in degrees/s around local X (beta), Y (gamma), Z (alpha).
			const delta = new Vector3(rate.beta ?? 0, rate.gamma ?? 0, rate.alpha ?? 0).applyAxisAngle(
				new Vector3(0, 0, 1),
				e.screenAngle * rad,
			);
			const angle = delta.length() * rad * dt;
			if (angle) pose.multiply(new Quaternion().setFromAxisAngle(delta.normalize(), angle)).normalize();
		}
		sample = true;
		if (!calibrated) center();
		gyro = true;
	}
	async function startTilt() {
		const attempt = ++sensorAttempt;
		tiltStarted = true;
		resetTilt();
		window.removeEventListener('deviceorientation', localSensor);
		const { api, capabilities } = party.session;
		const sensors = capabilities?.sensors;
		if (api && (sensors?.orientation !== false || sensors.motion)) {
			stream = sensors?.orientation === false ? { motion: true } : { orientation: true };
			try {
				const { status } = await api.sensors.start(stream);
				if (attempt !== sensorAttempt) return;
				if (status === 'prompt' || status === 'granted') return;
				stream = undefined;
				if (status === 'denied') return;
			} catch {
				if (attempt !== sensorAttempt) return;
				stream = undefined;
			}
		}
		try {
			const local = window.DeviceOrientationEvent as typeof DeviceOrientationEvent & {
				requestPermission?: () => Promise<string>;
			};
			if (
				local &&
				(!local.requestPermission || (await local.requestPermission()) === 'granted') &&
				attempt === sensorAttempt
			)
				window.addEventListener('deviceorientation', localSensor);
		} catch {
			resetTilt();
		}
	}
	function stopTilt() {
		++sensorAttempt;
		tiltStarted = false;
		if (stream) void party.session.api?.sensors.stop().catch(() => {});
		stream = undefined;
		window.removeEventListener('deviceorientation', localSensor);
		resetTilt();
	}
	function recenter() {
		center();
		if (touch && !gyro && !stream) void startTilt();
	}
	function start(code?: string) {
		touch = matchMedia('(pointer:coarse)').matches;
		audio ??= new AudioContext();
		void audio.resume();
		sound ??= effects(audio);
		if (touch) void startTilt();
		if (code) party.input({ type: 'pair', pin: code });
		else startRound();
	}
	let party: Party;
	let status = $state<ConnectionState>('offline'),
		guest = $state(false),
		notice = $state('');
	let invitation = $state(''),
		qr = $state(''),
		panel = $state(false),
		focus = false;
	let slot = $state(0),
		selection = $state(1),
		watch = $state(false);
	let roster = $state(initial().players);
	let labels = $state<{ name: string; x: number; y: number }[]>([]);
	let role = $state<Role>('solo'),
		pairing = $state(false),
		pin = $state(''),
		link = $state(''),
		pairQr = $state('');
	let expiry: ReturnType<typeof setTimeout>;
	function closePair() {
		clearTimeout(expiry);
		if (pairing && slot >= 0 && role === 'solo') party.input({ type: 'cancel-ticket' });
		pairing = false;
		pin = link = pairQr = '';
	}
	function requestTicket() {
		pin = link = pairQr = '';
		party.input({ type: 'request-ticket' });
	}
	function openPair() {
		panel = false;
		notice = '';
		pairing = true;
		resetInput();
		if (slot >= 0) requestTicket();
	}
	let inMission = $derived(phase === 'play' || phase === 'move');
	let paused = $state(false);
	let canContinue = $derived(
		inMission && slot >= 0 && !life && roster[slot]?.coins > 0 && role !== 'pc',
	);
	let promptContinue = $derived(canContinue && !roster[slot].declined);
	function decide(accept: boolean) {
		if (guest) party.input({ type: 'continue', accept, coins: roster[slot].coins });
		else if (chooseContinue(party.state, slot, accept)) party.sync(0, true);
	}
	let preview = $derived(guest && slot < 0 && !watch);
	let spectator = $derived(role === 'pc' || slot < 0 || !life);
	let view = $derived(
		slot >= 0 && life
			? slot
			: preview
				? selection
				: Math.max(
						0,
						roster.findIndex((p) => p.active && p.life),
					),
	);
	let lastHits = 0;
	let lastSnapshot = 0,
		lastTime = 0,
		seen = '',
		lastAttack = -1,
		lastBullet = -1;
	let canReconnect = $state(false),
		received = $state(false),
		wave = $state('');
	const shotCounts = [0, 0, 0, 0];
	function resetInput() {
		held.clear();
		stance();
	}
	function receive(s: Match, index: number) {
		lastSnapshot = performance.now();
		received = true;
		if (index !== slot) {
			slot = index;
			lastHits = s.players[index]?.hitsTaken ?? 0;
			covered = s.players[index]?.cover ?? false;
			watch = false;
			notice = '';
			center();
			held.clear();
		}
		if (
			index < 0 &&
			(s.players[selection].active || (!s.players[selection].life && !s.players[selection].coins))
		) {
			const free = s.players.findIndex((p, i) => i > 0 && !p.active && (p.life || p.coins));
			if (free > 0) selection = free;
		}
	}
	function setup() {
		party = new Party({
			ticket: (code, url) => {
				if (!pairing) return;
				pin = code;
				link = url;
				clearTimeout(expiry);
				expiry = setTimeout(() => {
					pin = '';
				}, 120000);
				void party.session.api?.qr
					.svg(url)
					.then((svg) => {
						if (link === url) pairQr = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
					})
					.catch(() => {});
			},
			role: (next) => {
				if (role === next) return;
				if (role === 'phone' && slot < 0) stopTilt();
				role = next;
				closePair();
				held.clear();
				center();
				const player = party.state.players[slot];
				covered = player?.cover ?? false;
				if (next === 'phone' && player) inverse = player.inverse;
			},
			status: (state, message) => {
				status = state;
				canReconnect = !!party.session.api;
				notice = message ?? '';
				guest = party.session.guest && state !== 'failed' && state !== 'offline';
				if (guest && !received) slot = -1;
				if (state === 'failed' || state === 'offline') {
					panel = false;
					closePair();
				}
				if (!guest && party.session.guest) {
					party.state = initial();
					slot = 0;
					received = false;
					watch = false;
					seen = '';
				}
			},
			focus: (open) => {
				focus = open;
				resetInput();
			},
			invite: (url, src) => {
				invitation = url;
				qr = src;
			},
			sensorEvent: parentSensor,
			receive,
			notice: (text) => (notice = text),
		});
		void party.session.connect();
	}
	async function copyLink(url = invitation) {
		try {
			await navigator.clipboard.writeText(url);
			notice = '초대 링크를 복사했습니다';
		} catch {
			notice = '링크를 선택해서 복사하세요';
		}
	}
	function startRound() {
		if (guest) {
			party.input({ type: 'claim', slot: selection, inverse });
			return;
		}
		const s = party.state;
		s.players[0].inverse = inverse;
		startMatch(s);
		party.sync(0, true);
		panel = false;
	}
	let grenadeX = $state(0),
		grenadeY = $state(0),
		markThrower = $state(false);
	let cancelled = false,
		warning = $state(''),
		beep = -1,
		blastTime = 0;
	const releasePoint = new Vector3();
	function shoot() {
		if (covered && !spectator && phase === 'play' && !focus && !panel && !pairing) {
			if (guest) party.input({ type: 'return' });
			else throwBack(party.state, slot);
			return;
		}
		if (
			focus ||
			panel ||
			pairing ||
			spectator ||
			phase !== 'play' ||
			covered ||
			posture > 0.32 ||
			ammo === 0 ||
			elapsed === 0
		)
			return;
		const ray = new Raycaster();
		ray.setFromCamera(new Vector2(cx / 50 - 1, 1 - cy / 50), game.camera);
		const direction = ray.ray.direction.toArray();
		if (guest) party.input({ type: 'fire', direction });
		else if (fire(party.state, 0, direction) === undefined) return;
		sound?.fire();
		recoil = 1;
		flash = true;
		setTimeout(() => (flash = false), 75);
	}
	function stance() {
		if (!party || spectator || phase !== 'play') return;
		const incoming = inverse !== !!held.size;
		if (incoming && !covered) sound?.duck();
		covered = incoming;
		if (guest) party.input({ type: 'cover', value: covered });
		else setCover(party.state, 0, covered);
	}
	// A second mouse button does not dispatch another pointerdown while the first is held.
	function chord(e: MouseEvent) {
		if (e.button === 0 && e.buttons & 2) shoot();
	}
	function pointer(e: PointerEvent) {
		if (phase !== 'play' || spectator || focus || panel || pairing) return;
		canvas.setPointerCapture(e.pointerId);
		if (e.pointerType === 'mouse') {
			aim(e);
			if (e.button === 0) {
				shoot();
				return;
			}
			if (e.button !== 2) return;
		} else {
			touch = true;
			cx = cy = 50;
			if (e.clientX >= innerWidth / 2) {
				shoot();
				return;
			}
		}
		held.add(e.pointerId);
		stance();
	}
	function aim(e: PointerEvent) {
		if (e.pointerType === 'mouse') {
			touch = false;
			cx = (e.clientX / innerWidth) * 100;
			cy = (e.clientY / innerHeight) * 100;
		} else if (!gyro && phase === 'play') {
			dragX -= e.movementX * 0.005;
			dragY -= e.movementY * 0.005;
		}
	}
	function release(e: PointerEvent) {
		held.delete(e.pointerId);
		stance();
	}
	function key(e: KeyboardEvent) {
		if (focus || panel || pairing) return;
		if (e.key === 'Enter' && e.type === 'keydown') {
			if (
				(status !== 'hosting' && status !== 'connected') ||
				e.defaultPrevented ||
				e.repeat ||
				e.isComposing ||
				e.altKey ||
				e.ctrlKey ||
				e.metaKey ||
				e.shiftKey ||
				(e.target instanceof HTMLElement &&
					(e.target.isContentEditable || e.target.closest('input, textarea, select, button, a')))
			)
				return;
			e.preventDefault();
			void party.session.api?.chat.open().catch(() => (notice = '채팅을 열 수 없습니다'));
			return;
		}
		if (spectator || phase !== 'play' || e.code !== 'Space') return;
		e.preventDefault();
		if (e.type === 'keydown') held.add(-1);
		else held.delete(-1);
		stance();
	}
	function drawGrenade(s: Match, dt: number) {
		const { grenade, signal, blast, targets, fx } = game;
		const g = s.grenade && sameRoute(s, view, s.grenade.from) ? s.grenade : null;
		warning = '';
		markThrower = false;
		if (!g) {
			if (grenade.visible && !cancelled) {
				blast.position.copy(grenade.position);
				blastTime = 0.34;
				fx.sparks(blast.position);
				sound?.blast();
			}
			grenade.visible = false;
			beep = -1;
		} else {
			const age = s.elapsed - g.release;
			cancelled = s.elapsed < g.release;
			const target = g.to === view;
			const back = g.returned !== null;
			const hand = targets[g.from].pose.hand;
			const end = relativeToStop(stage, locationX(s, g.to), -0.57);
			end.y = 0.16;
			const start = spot(stage, g.from, elapsed).point;
			start.y += 1.65;
			if (age < 0 || !grenade.visible) {
				releasePoint.copy(hand.lengthSq() ? hand : start);
				if (age >= 0) releasePoint.copy(start);
			}
			grenade.visible = true;
			grenade.rotation.z = age * 8;
			signal.color.setHex(back ? 0x62ffcb : Math.sin(age * 25) > 0 ? 0xff3000 : 0xffed7e);
			if (age < 0) {
				grenade.position.copy(releasePoint);
				const marker = start.clone();
				marker.y += 0.65;
				marker.project(game.camera);
				markThrower = Math.abs(marker.x) < 1 && Math.abs(marker.z) < 1;
				grenadeX = 50 + marker.x * 50;
				grenadeY = 50 - marker.y * 50;
				if (target) warning = '수류탄 준비 · 투척병을 저지하세요';
			} else {
				const t = Math.min(
					1,
					back ? (elapsed - g.returned!) / returnFlight : (elapsed - g.release) / flight,
				);
				grenade.position.copy(back ? end : releasePoint).lerp(back ? start : end, t);
				grenade.position.y += 4 * t * (1 - t) * (back ? 2.4 : 2);
				if (!back && age >= flight) {
					const landed = age - flight;
					grenade.position.y += Math.abs(Math.sin(landed * 13)) * 0.26 * Math.exp(-landed * 4);
				}
				const left = Math.max(0, fuse + flight - age);
				if (target) {
					warning = back
						? '되던지기 성공'
						: age < flight
							? '수류탄 접근 · 엄폐하세요'
							: (covered ? '사격으로 되던지기' : '엄폐 후 사격으로 되던지기') + ' · ' + left.toFixed(1);
					const pulse = Math.ceil(left * 3);
					if (!back && beep !== pulse) {
						beep = pulse;
						tone(left < 1 ? 1380 : 880);
					}
				}
				if (back && beep !== -2) {
					beep = -2;
					sound?.toss();
				}
			}
		}
		blastTime = Math.max(0, blastTime - dt);
		blast.visible = blastTime > 0;
		blast.scale.setScalar(0.5 + (0.34 - blastTime) * 9);
		blast.material.opacity = blastTime * 2;
	}
	function vibrateOnHit() {
		if (role === 'pc' || (!touch && role !== 'phone') || document.hidden) return;
		const api = party.session.api;
		if (api) {
			if (party.session.capabilities?.vibration !== false) void api.vibrate(80).catch(() => {});
		} else {
			navigator.vibrate?.(80);
		}
	}
	function frame(now: number) {
		const dt = Math.min(0.1, (now - last) / 1000);
		last = now;
		// Avoid competing with ICE setup for GPU and main thread time on entry.
		if (guest && !received) return;
		const { targets, renderer, scene, camera, fx, rounds } = game;
		const s = party.state;
		if (!guest) {
			tick(s, dt);
			party.sync(now);
		}
		const key = [s.round, s.stage, s.wave, divided(s.stage) ? s.teams[view] : 0].join('/');
		const changed = key !== seen;
		const newSector = !seen || s.stage !== stage || s.round !== Number(seen.split('/')[0]);
		const oldPhase = phase;
		if (changed) {
			seen = key;
			lastStep = 0;
			lastBullet = -1;
			lastAttack = -1;
			rounds.clear();
			game.grenade.visible = false;
			beep = -1;
			if (newSector) {
				center();
				held.clear();
			}
			for (const target of targets) Object.assign(target.pose, motion());
			s.players.forEach((p, i) => (shotCounts[i] = p.shots));
			covered = s.players[slot]?.cover ?? false;
			if (!guest && !newSector && s.phase === 'play') stance();
		}
		if (role === 'phone' && s.players[slot]) inverse = s.players[slot].inverse;
		phase = s.phase;
		paused = awaitingContinue(s);
		stage = s.stage;
		wave = s.waves > 1 ? 'WAVE ' + (s.wave + 1) + ' / ' + s.waves : '';
		const lag =
			guest && received && !paused
				? Math.min(0.1, Math.max(0, (performance.now() - lastSnapshot) / 1000))
				: 0;
		elapsed = s.elapsed + (phase === 'play' ? lag : 0);
		move = s.move + (phase === 'move' ? lag : 0);
		timer = s.timer;
		if (oldPhase !== phase && phase === 'move') {
			held.clear();
			covered = false;
		}
		const player = s.players[slot];
		if (player) {
			// Replicated hit counts exclude timer penalties and repeated snapshots.
			if (player.hitsTaken > lastHits) vibrateOnHit();
			lastHits = player.hitsTaken;
			if (!changed && player.life < life) {
				hit = true;
				shock = 1;
				sound?.impact();
				setTimeout(() => (hit = false), 250);
			}
			if (!changed && player.ammo === magazineSize && ammo < magazineSize) sound?.load();
			if (!changed && player.score > score) {
				confirmed = true;
				confirmTime = 0.14;
				sound?.hit();
			}
			if (!life && player.life) {
				held.clear();
				covered = player.cover;
				center();
			}
			life = player.life;
			ammo = player.ammo;
			score = player.score;
			reload = player.reload;
		} else {
			life = 0;
			score = 0;
		}
		if (
			s.players.some((p, i) => {
				const prev = roster[i];
				return (
					p.name !== prev.name ||
					p.life !== prev.life ||
					p.coins !== prev.coins ||
					p.declined !== prev.declined ||
					p.active !== prev.active ||
					p.score !== prev.score ||
					p.cover !== prev.cover
				);
			})
		)
			roster = s.players.map((p) => ({ ...p }));
		if (spectator) covered = s.players[view].cover;
		confirmTime -= dt;
		if (confirmTime <= 0) confirmed = false;
		attacker = s.attacker;
		threatened = s.victim === view;
		if (attacker !== lastAttack && attacker >= 0 && s.victim === view) tone(900);
		lastAttack = attacker;
		if (rounds.advance(dt) && covered) {
			const impact = relativeToStop(stage, locationX(s, view), -squadCover.depth - 0.18);
			impact.y = 1.14;
			fx.sparks(impact);
			sound?.distant();
		}
		if (s.bullet && sameRoute(s, view, s.bullet.from) && lastBullet !== s.bullet.impact) {
			lastBullet = s.bullet.impact;
			const shooter = targets[s.bullet.from].pose;
			shooter.kick = 1;
			const destination = relativeToStop(stage, locationX(s, s.bullet.to), -0.12);
			destination.y = 1.62;
			const from = shooter.muzzle.lengthSq()
				? shooter.muzzle
				: spot(stage, s.bullet.from, elapsed).point.add(new Vector3(0, 1.5, 0));
			rounds.launch(
				from,
				destination,
				s.bullet.to === view,
				Math.max(0, dangerFlight + elapsed - s.bullet.impact),
			);
			sound?.distant();
		}
		const previous = changed ? elapsed : lastTime;
		lastTime = elapsed;
		const team = s.teams[view];
		routeName = team ? 'B · 동쪽 부두' : 'A · 서쪽 부두';
		routeText = '';
		if (divided(stage)) {
			const remaining = s.dead.reduce((n, dead, k) => n + Number(!dead && sameRoute(s, view, k)), 0);
			const other = s.players.some((p, i) => p.active && p.life && s.teams[i] !== team)
				? s.dead.filter((d) => !d).length - remaining
				: 0;
			routeText =
				routeName +
				'　' +
				(remaining ? '잔여 ' + remaining : '확보') +
				(other ? '　/　반대편 ' + other : '');
		}
		const traveling = phase === 'move' && stage < stops.length - 1;
		const t = traveling ? ease((move - 0.48) / 2.77) : 0;
		const gait = Math.sin(t * Math.PI),
			steps = t * 9 * Math.PI;
		if (traveling && Math.floor(t * 9) > lastStep) {
			lastStep = Math.floor(t * 9);
			sound?.step();
		}
		const a = stops[stage],
			b = stops[Math.min(stops.length - 1, stage + 1)];
		const heading = a.yaw + (b.yaw - a.yaw) * ease((t - 0.38) / 0.61);
		const crouch = covered && phase === 'play';
		posture = Math.max(0, Math.min(1, posture + dt * (crouch ? 4.75 : -4.2)));
		const low = ease(posture),
			dip = Math.sin(Math.PI * posture);
		recoil *= Math.exp(-dt * 21);
		shock *= Math.exp(-dt * 8);
		const routeShift = (i: number) =>
			road(stage, s.teams[i]) * (1 - t) + road(stage + 1, s.teams[i]) * t;
		const x = a.x + (b.x - a.x) * t + routeShift(view),
			z = a.z + (b.z - a.z) * t;
		// The camera and squad use the same firing line, including on split routes.
		const traveled = Math.hypot(b.x - a.x, b.z - a.z) * t;
		const vault =
			ease(traveled / (squadCover.depth - 0.35)) *
			(1 - ease((traveled - squadCover.depth - 0.45) / 1.5));
		function placePlayer(
			position: Vector3,
			i: number,
			duck: number,
			height: number,
			sway = 0,
			kick = 0,
		) {
			const lateral = offsets[i] + 0.13 * duck + sway;
			const setback = 0.11 * duck + kick;
			position.set(
				x + routeShift(i) - routeShift(view) + Math.cos(heading) * lateral + Math.sin(heading) * setback,
				height,
				z - Math.sin(heading) * lateral + Math.cos(heading) * setback,
			);
		}
		placePlayer(
			camera.position,
			view,
			low,
			1.73 - 0.86 * low - 0.055 * dip + 0.55 * vault + 0.05 * Math.sin(steps * 2) * gait,
			0.045 * dip + 0.045 * Math.sin(steps) * gait,
			0.06 * dip + recoil * 0.035,
		);
		let yaw = 0,
			pitch = 0;
		if (touch && phase === 'play') {
			if (gyro) {
				const r = new Euler().setFromQuaternion(relative.multiplyQuaternions(origin, pose), 'YXZ');
				yaw = r.y;
				pitch = r.x;
			} else {
				yaw = dragX;
				pitch = dragY;
			}
			cx = cy = 50;
		}
		const limit = (v: number, n: number) => Math.max(-n, Math.min(n, v * gain)) * (1 - low);
		const q = new Quaternion().setFromEuler(
			new Euler(
				-0.058 +
					limit(pitch, 0.4) +
					low * 0.16 -
					dip * 0.092 +
					recoil * 0.052 +
					shock * 0.08 -
					0.05 * gait,
				heading + Math.atan2(offsets[view], 9) + limit(yaw, 0.72) + shock * 0.035,
				-0.034 * low -
					0.052 * dip +
					gait * (Math.sin(steps) * 0.021 + (b.yaw - a.yaw) * 0.033) +
					shock * 0.055,
				'YXZ',
			),
		);
		if (role === 'pc' && inMission) {
			const reverse = !traveling && Math.floor(elapsed / 6) % 2 === 1;
			const side = offsets[view] * 0.5 + 2.6 * Math.sin(now * 0.00038),
				depth = reverse ? -6 : 4.6;
			camera.position.set(
				x + Math.cos(heading) * side + Math.sin(heading) * depth,
				reverse ? 1.85 : 4.5,
				z - Math.sin(heading) * side + Math.cos(heading) * depth,
			);
			const target = reverse ? 0.55 : 3.4;
			camera.lookAt(x - Math.sin(heading) * target, 1, z - Math.cos(heading) * target);
		} else camera.quaternion.slerp(q, 1 - Math.exp(-dt * (traveling ? 15 : 36)));
		camera.updateMatrixWorld();
		targets.forEach((target, i) => {
			const { model, pose } = target;
			if (!sameRoute(s, view, i)) {
				model.visible = false;
				return;
			}
			const dead = s.dead[i];
			if (dead && !target.dead && !changed) {
				const spark = model.position.clone();
				spark.y += 1.35 - 0.75 * pose.duck;
				fx.sparks(spark);
			}
			target.dead = dead;
			const role = enemyRole(stage, i);
			pose.role = role;
			const delay = lanes[stage][i][2];
			const age = phase === 'ready' ? 4 : elapsed - delay;

			model.visible = age >= 0 && (!dead || pose.fall < 1.6);
			pose.time = now * 0.001 + i;
			pose.stride = dead ? 0 : 1 - ease((age - 0.52) / 0.26);
			pose.side = i % 2 ? 1 : -1;
			if (dead) pose.fall += dt;
			const cycle = (age + i * 0.79) % 4.7;
			pose.duck = s.duck[i];
			const throwing = s.grenade?.from === i && !dead;
			pose.cast = throwing ? Math.max(0, 1 + (elapsed - s.grenade!.release) / windup) : 0;
			pose.step =
				role === 'rush' && !dead ? Math.cos(Math.max(0, age - 0.78) * 3) * ease(age - 0.78) : 0;
			pose.brace = role === 'sniper' && !dead ? (i === attacker ? 1 : 0.55) * (1 - pose.duck) : 0;
			pose.windup = i === attacker ? 0.58 + 0.4 * Math.sin(elapsed * 27) : 0;
			pose.kick = Math.max(0, pose.kick - 6 * dt);
			if (
				!dead &&
				!throwing &&
				role !== 'grenadier' &&
				pose.duck < 0.45 &&
				i !== attacker &&
				age > 1 &&
				(role === 'rush' ? [1.65, 1.84, 2.03] : [1.95]).some(
					(at) => cycle > at && cycle - (elapsed - previous) <= at,
				) &&
				phase === 'play'
			) {
				pose.kick = 1;
				sound?.distant();
				const miss = relativeToStop(stage, road(stage, team) + pose.side * 1.28, -0.95);
				miss.y = 1.15;
				rounds.launch(pose.muzzle, miss, false);
			}
			const { point, lateral, distance } = spot(stage, i, phase === 'ready' ? 4 : elapsed - pose.fall);
			model.position.copy(point);
			const fall = ease(pose.fall / 0.65);
			model.rotation.set(0, a.yaw - Math.atan2(lateral, distance), 0, 'YXZ');
			model.rotateX(-1.4 * fall);
			model.rotateZ(pose.side * 0.39 * fall);
			model.position.y = elevation(stage, i) + fall * 0.14;
			// Simple fallback rigs have no animated weapon attachment.
			if (!game.rigged) {
				pose.muzzle.set(0, 1.43, 0.91).applyQuaternion(model.quaternion).add(model.position);
			}
			target.down = !model.visible || pose.duck > 0.76;
			if (i === attacker && s.victim === view) {
				const mark = model.position.clone();
				mark.y += 2;
				mark.project(camera);
				dangerX = Math.min(95, Math.max(5, 50 + mark.x * 50));
				dangerY = Math.min(75, Math.max(20, 50 - mark.y * 50));
			}
		});
		const names = [];
		for (const [i, { model, pose: buddy }] of game.squad.entries()) {
			const member = s.players[i],
				ai = !member.active || !member.life;
			model.visible =
				(role === 'pc' || i !== view) &&
				(member.used || i === 1) &&
				(traveling || !divided(stage) || s.teams[i] === team);
			if (!model.visible) continue;
			buddy.time = now * 0.001;
			buddy.stride = ease(t * 7) * ease((1 - t) * 7) * (1 - vault);
			const hiding = ai ? (elapsed + i * 0.37) % 4.1 > 3 && !traveling : member.cover && !traveling;
			buddy.duck =
				ai || traveling
					? Math.max(0, Math.min(1, buddy.duck + dt * (hiding ? 4.75 : -4.2)))
					: ease(member.posture);
			buddy.duck = Math.max(buddy.duck, vault);
			buddy.kick = Math.max(0, buddy.kick - 7 * dt);
			buddy.cast =
				s.grenade?.to === i && s.grenade.returned !== null
					? 0.75 + (elapsed - s.grenade.returned) * 2
					: 0;
			const firing = ai ? elapsed % 1.34 < dt : shotCounts[i] !== member.shots;
			if (phase === 'play' && !hiding && firing) {
				buddy.kick = 1;
				sound?.distant();
				const impact = relativeToStop(stage, road(stage, team) - 0.34, -lanes[stage][2][1] + 0.32);
				impact.y = 0.67;
				fx.streak(buddy.muzzle, impact);
			}
			shotCounts[i] = member.shots;
			placePlayer(model.position, i, buddy.duck, 1.32 * vault);
			model.scale.y = game.rigged ? 1 : 1 - 0.43 * buddy.duck;
			model.rotation.y =
				heading +
				Math.PI +
				(1 - buddy.stride) * (Math.atan2(offsets[i], 9) + Math.sin(now * 0.002) * 0.04);
			const mark = model.position.clone();
			mark.y += 2 - 0.7 * buddy.duck;
			mark.project(camera);
			if (
				Math.abs(mark.x) < 0.95 &&
				Math.abs(mark.y) < 0.95 &&
				Math.abs(mark.z) < 1 &&
				phase === 'play' &&
				!covered
			)
				names.push({
					name: ai ? 'AI · P' + (i + 1) : member.name || 'P' + (i + 1),
					x: 50 + mark.x * 50,
					y: 50 - mark.y * 50,
				});
		}
		labels = names;
		game.update(dt);
		drawGrenade(s, dt);
		renderer.render(scene, camera);
	}
	onMount(() => {
		game = harbor(canvas);
		setup();
		let id = 0;
		function draw(now: number) {
			frame(now);
			id = requestAnimationFrame(draw);
		}
		id = requestAnimationFrame(draw);
		const reset = () => {
			held.clear();
			stance();
		};
		const resume = () => {
			if (document.hidden) {
				reset();
				++sensorAttempt;
				stream = undefined;
				resetTilt();
			} else if (tiltStarted && touch && role !== 'pc' && (inMission || phase === 'ready'))
				void startTilt();
		};
		document.addEventListener('visibilitychange', resume);
		window.addEventListener('blur', reset);
		return () => {
			document.removeEventListener('visibilitychange', resume);
			clearTimeout(expiry);
			stopTilt();
			party.session.dispose();
			window.removeEventListener('blur', reset);
			cancelAnimationFrame(id);
			game.dispose();
			audio?.close();
		};
	});
</script>

<svelte:head><title>Gyro Rail Shooter · 항만 침투</title></svelte:head>
<svelte:window onkeydown={key} onkeyup={key} />
<canvas
	bind:this={canvas}
	onmousedown={chord}
	onpointerdown={pointer}
	onpointermove={aim}
	onpointerup={release}
	onpointercancel={release}
	oncontextmenu={(e) => e.preventDefault()}
></canvas>
{#if inMission && !preview}
	<div class={['hud', { hit, flash }]}>
		<header>
			<b>
				{spectator ? '관전 · ' : ''}P{view + 1}　{'♥ '.repeat(roster[view].life)}<span class="credit">
					◉ {roster[view].coins}
				</span>
			</b><strong>
				{Math.ceil(timer)}
			</strong><b>{String(roster[view].score).padStart(6, '0')}</b>
		</header>
		{#if (wave || routeText) && phase === 'play'}<small class="wave">{routeText} {wave}</small>{/if}
		{#each labels as marker}
			<span class="tag" style:left={marker.x + '%'} style:top={marker.y + '%'}>{marker.name}</span>
		{/each}
		{#if phase === 'move'}
			<div class="transition">
				<small>{stage === stops.length - 1 ? 'OPERATION COMPLETE' : 'SECTOR 0' + (stage + 2)}</small>
				<div>
					{stage === stops.length - 1
						? '항만 확보'
						: stage + 1 === forkStart
							? '경로 분기 · ' + routeName
							: stage + 1 === mergeStage
								? '합류 · ' + zones[stage + 1]
								: zones[stage + 1]}
				</div>
			</div>
		{:else if !spectator}
			{#if markThrower && !covered}<span
					class="tag thrower"
					style:left={grenadeX + '%'}
					style:top={grenadeY + '%'}
				>
					투척병
				</span>{/if}
			{#if warning}<div class="grenade-warning">{warning}</div>{/if}
			{#if !covered && posture <= 0.32}
				<div class={['aim', { confirmed }]} style:left={cx + '%'} style:top={cy + '%'}>•</div>
				{#if attacker >= 0 && threatened}<div
						class="alert"
						style:left={dangerX + '%'}
						style:top={dangerY + '%'}
					>
						!
					</div>{/if}
				{#if !ammo && !warning}<h2>엄폐하여 재장전</h2>{/if}
			{/if}
			<footer>
				<b>
					{ammo} / {magazineSize}
					<span class="rounds">
						{#each Array(magazineSize) as _, i}<i
								class={i < ammo ||
								(covered && i + 1 <= ammo + (reload / reloadSeconds) * (magazineSize - ammo))
									? 'full'
									: ''}
							></i>{/each}
					</span>
				</b>
				<label>
					감도 <input type="range" min=".1" max="2.5" step=".1" bind:value={gain} />
					{gain.toFixed(1)}
				</label>
				<button onclick={recenter}>◎ 재정렬</button>
			</footer>
		{/if}
	</div>
	{#if promptContinue}
		<section class="continue" aria-label="계속 플레이">
			<div>
				<small>P{slot + 1}　/　COIN × {roster[slot].coins}</small>
				<h2>CONTINUE?</h2>
				<p>코인 1개로 현재 작전을 계속하시겠습니까?<br />라이프 3개 · 탄약 충전 · 점수 유지</p>
				<button onclick={() => decide(true)}>예 · 계속하기</button>
				<button class="dark" onclick={() => decide(false)}>아니오</button>
			</div>
		</section>
	{:else if canContinue}
		<button class="return" onclick={() => decide(true)}>다시 참가 · 코인 1개</button>
	{/if}
	{#if paused && !promptContinue}<div class="transition">
			{role === 'pc' && !life ? '휴대폰에서 계속 여부를 선택하세요' : '계속 플레이 선택 대기 중'}
		</div>{/if}
	{#if slot < 0}<button class="return" onclick={() => (watch = false)}>난입하기</button>{/if}
{:else}
	<main class={{ compact: guest }}>
		<small>01　/　BREAKWATER　 ·　 항만 침투　/　COIN × {startingCoins}</small>
		{#if !guest || !inMission}
			<h1>
				{phase === 'over' ? 'GAME OVER' : phase === 'clear' ? 'ALL CLEAR' : 'GYRO'}<br /><em>
					{phase === 'ready' ? 'RAIL SHOOTER' : score + ' PTS'}
				</em>
			</h1>
		{:else}
			<h3>작전 진행 중 · {zones[stage]}</h3>
		{/if}
		{#if status === 'hosting' || status === 'connected'}
			<div class="lineup">
				{#each roster as member, i}
					<button
						class={['slot', { selected: preview ? i === selection : slot === i }]}
						disabled={!preview || member.active || (!member.life && !member.coins)}
						onclick={() => (selection = i)}
					>
						P{i + 1} · {member.active
							? member.name || (i === 0 ? '호스트' : '참가 중')
							: member.life
								? 'AI'
								: member.coins && inMission
									? '코인 1개로 난입'
									: '탈락'}
						{#if phase !== 'ready'}<span>{member.score} 점</span>{/if}
					</button>
				{/each}
			</div>
		{/if}
		{#if !guest || preview}
			<p>
				모바일　기울여 조준 · 왼쪽 {inverse ? '노출' : '엄폐'} · 오른쪽 사격<br />PC　마우스 조준 ·
				우클릭 / Space {inverse ? '노출' : '엄폐'} · 좌클릭 사격
			</p>
			<label><input type="checkbox" bind:checked={inverse} /> 기본 엄폐 · 누르는 동안 노출</label>
			{#if guest}
				<label>
					감도 <input type="range" min=".1" max="2.5" step=".1" bind:value={gain} />
					{gain.toFixed(1)}
				</label>
			{/if}
			<div class="actions">
				<button
					disabled={guest &&
						(status !== 'connected' ||
							!received ||
							roster[selection].active ||
							(!roster[selection].life && !roster[selection].coins))}
					onclick={() => start()}
				>
					{guest
						? inMission
							? '난입하기'
							: '참가 준비'
						: phase === 'ready'
							? '작전 시작'
							: '다시 도전'}　　 ▶
				</button>
				{#if guest && status === 'connected'}<button class="dark" onclick={() => (watch = true)}>
						관전
					</button>{/if}
			</div>
		{:else}
			<p>{slot < 0 ? '관전 중' : 'P' + (slot + 1) + ' 참가 완료'} · 호스트의 작전 시작을 기다립니다.</p>
			{#if slot < 0}<button onclick={() => (watch = false)}>슬롯 선택</button>{/if}
		{/if}
		{#if status === 'opening' || status === 'joining'}<p>Ember 연결 중…</p>{/if}
		{#if status === 'offline' && canReconnect}
			<button class="dark" onclick={() => party.session.connect()}>Ember 연결</button>
		{/if}
		{#if status === 'failed'}
			<div>{notice} <button class="dark" onclick={() => party.session.connect()}>재연결</button></div>
		{:else if notice}<p>{notice}</p>{/if}
	</main>
{/if}
{#if status === 'hosting' || status === 'connected'}
	<div class={['online', { battle: inMission && !preview }]}>
		{#if role === 'solo'}
			<button disabled={guest && !received} onclick={openPair}>
				{slot < 0 ? '코드 입력' : '휴대폰 연결'}
			</button>
		{:else}
			<button onclick={() => party.input({ type: 'unpair' })}>
				{role === 'pc' ? 'PC 조작 복귀' : '연결 해제'}
			</button>
		{/if}
		{#if invitation}<button
				onclick={() => {
					closePair();
					panel = !panel;
					resetInput();
				}}
			>
				초대 · {roster.filter((p) => p.active).length}/4
			</button>{/if}
		{#if !inMission || preview}<button onclick={() => party.session.leave()}>
				{guest ? '나가기' : '방 닫기'}
			</button>{/if}
	</div>
	{#if pairing}
		<aside class="pair">
			{#if slot >= 0}
				<small>P{slot + 1}　/　휴대폰 연결</small>
				{#if pairQr}<img src={pairQr} alt="컨트롤러 참가 QR 코드" />{/if}
				휴대폰에서 QR을 열고 ‘코드 입력’을 선택하세요.
				{#if pin}<output>{pin}</output>2분 동안 한 번만 사용 가능
				{:else if link}코드 만료{:else}코드 요청 중…{/if}
				{#if link}<div>
						<button onclick={() => copyLink(link)}>링크 복사</button>
						<button class="dark" onclick={requestTicket}>재발급</button>
					</div>{/if}
			{:else}
				<small>모바일 컨트롤러</small>
				PC의 ‘휴대폰 연결’에 표시된 숫자 6자리를 입력하세요.
				<form
					onsubmit={(e) => {
						e.preventDefault();
						notice = '';
						void start(pin);
					}}
				>
					<input
						aria-label="연결 코드"
						required
						pattern={'[0-9]{6}'}
						inputmode="numeric"
						maxlength="6"
						placeholder="000000"
						bind:value={pin}
					/>
					<button type="submit">연결하기</button>
				</form>
			{/if}
			{notice}
			<button class="dark" onclick={closePair}>닫기</button>
		</aside>
	{:else if panel && invitation}
		<aside>
			<small>EMBER　/　협동 작전</small>
			{#if qr}<img src={qr} alt="참가 QR 코드" />{/if}
			<input
				readonly
				value={invitation}
				aria-label="초대 링크"
				onclick={(e) => e.currentTarget.select()}
			/>
			<div>
				<button onclick={() => copyLink()}>링크 복사</button>
				<button class="dark" onclick={() => (panel = false)}>닫기</button>
			</div>
			{notice}
		</aside>
	{/if}
{/if}

<style>
	:global(body) {
		margin: 0;
		background: #122232;
		color: white;
		font:
			600 16px Arial,
			sans-serif;
		user-select: none;
	}
	canvas,
	main,
	.hud {
		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		touch-action: none;
	}
	main {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: start;
		padding-left: 7vw;
		background: linear-gradient(90deg, #061325ed, #0b1d3099 45%, transparent 82%);
	}
	small {
		letter-spacing: 2px;
		color: #ffcc45;
	}
	h1 {
		font: italic 1000 min(12vw, 19vh)/0.85 Arial;
		letter-spacing: -0.06em;
		margin: 0.22em 0 0;
	}
	em {
		font-size: 0.53em;
		color: #ffc339;
	}
	p,
	label {
		font-size: clamp(12px, 2vh, 17px);
		line-height: 1.8;
	}
	button {
		border: 0;
		color: #101d27;
		background: #ffc339;
		font: bold 16px Arial;
		padding: 12px 20px;
		cursor: pointer;
	}
	main button {
		margin-top: 3vh;
		padding: 16px 38px;
		transform: skew(-6deg);
	}
	button:hover {
		background: white;
	}
	.credit {
		color: #ffcc45;
		font-size: 14px;
		margin-left: 6px;
	}
	.continue {
		position: fixed;
		inset: 0;
		background: #041225ad;
		display: grid;
		place-items: center;
		text-align: center;
	}
	.continue div {
		padding: clamp(12px, 4vh, 30px) 24px;
		background: #08182bee;
		border-top: 4px solid #ffc339;
	}
	.continue h2 {
		position: static;
		transform: none;
		margin: 6px 0;
		color: white;
		background: none;
		padding: 0;
		font: italic 1000 clamp(32px, 10vh, 66px)/1 Arial;
	}
	.continue p {
		margin: 8px 0 16px;
	}
	.continue button {
		margin: 0 3px;
	}
	.hud {
		pointer-events: none;
		box-shadow: inset 0 0 8vw #12233688;
	}
	.transition {
		position: absolute;
		bottom: 10%;
		left: 6%;
		padding: 0.45em 1.2em;
		border-left: 5px solid #ffc339;
		background: linear-gradient(90deg, #0a1528dd, transparent);
		font: italic 900 clamp(20px, 4vh, 40px) Arial;
		animation: enter 0.4s ease-out both;
		text-shadow: 0 2px 5px #000;
	}
	.transition small {
		font: 700 12px monospace;
		letter-spacing: 0.18em;
	}
	@keyframes enter {
		from {
			opacity: 0;
			transform: translateX(-22px);
		}
	}
	.alert {
		position: absolute;
		transform: translate(-50%, -50%);
		color: white;
		background: #e52913;
		box-shadow: 0 0 18px #ff4712;
		border: 2px solid white;
		border-radius: 50%;
		font: 900 24px Arial;
		width: 30px;
		text-align: center;
	}
	.rounds {
		display: flex;
		gap: 2px;
		margin-top: 4px;
	}
	i {
		width: 5px;
		height: 10px;
		border-radius: 3px 3px 0 0;
		background: #596470;
	}
	i.full {
		background: #ffd245;
	}
	@media (max-width: 600px) {
		footer label {
			padding: 3px;
		}
		input[type='range'] {
			width: 64px;
		}
		footer button {
			font-size: 12px;
			padding: 10px;
		}
		header,
		footer {
			font-size: 14px;
		}
		b {
			padding: 6px;
		}
		i {
			width: 3px;
		}
	}
	.hit {
		box-shadow: inset 0 0 15vw red;
	}
	.flash {
		background: #fff3;
	}
	header,
	footer {
		position: absolute;
		display: flex;
		align-items: center;
		justify-content: space-between;
		left: 3%;
		right: 3%;
		top: 4%;
		font: italic bold 22px monospace;
		text-shadow: 1px 2px 4px black;
	}
	footer {
		top: auto;
		bottom: 4%;
	}
	footer label,
	footer button {
		pointer-events: auto;
	}
	b,
	footer label,
	strong {
		background: #071a2cbb;
		padding: 7px 14px;
	}
	strong {
		font-size: 32px;
		color: #ffd042;
	}
	.aim.confirmed {
		border-color: #ffd43a;
		background: #e683144a;
		box-shadow: 0 0 14px #ffca2f;
	}
	.aim.confirmed::after {
		content: '×';
		font: 900 38px/26px Arial;
		position: absolute;
		inset: 0;
		color: #fff2ba;
	}
	.aim {
		position: absolute;
		transform: translate(-50%, -50%);
		width: 26px;
		line-height: 26px;
		text-align: center;
		border: 2px solid white;
		border-radius: 50%;
		filter: drop-shadow(0 1px 2px black);
	}
	h2 {
		position: absolute;
		top: 18%;
		text-align: center;
		width: 100%;
		color: #ffd44f;
		text-shadow: 0 2px 4px black;
	}
	.lineup,
	.actions,
	.online {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.lineup {
		margin-top: 12px;
		max-width: 80vw;
	}
	main .slot {
		padding: 8px 12px;
		margin: 0;
		background: #253444db;
		color: white;
		font-size: 13px;
		max-width: 170px;
		text-overflow: ellipsis;
		overflow: hidden;
		white-space: nowrap;
	}
	.slot span {
		display: block;
		font: 12px monospace;
	}
	main .selected {
		background: #ffcb43;
		color: #11213a;
	}
	button:disabled {
		cursor: default;
	}
	.actions button:disabled {
		opacity: 0.5;
	}
	.dark,
	.online button,
	.return {
		background: #142334e8;
		color: white;
	}
	.online {
		position: fixed;
		top: 4%;
		right: 3%;
		justify-content: end;
	}
	.online.battle {
		top: calc(4% + 50px);
	}
	.online button {
		font-size: 13px;
		padding: 8px 10px;
	}
	.return {
		position: fixed;
		bottom: 6%;
		right: 4%;
	}
	aside {
		position: fixed;
		right: 3%;
		top: 10%;
		display: grid;
		gap: 12px;
		background: #112237fa;
		padding: 20px;
		width: min(290px, 78vw);
		max-height: 73dvh;
		overflow: auto;
	}
	.pair {
		font-size: 14px;
		line-height: 1.45;
		grid-template-columns: minmax(0, 1fr);
	}
	.pair output,
	.pair input {
		font: bold 26px monospace;
		letter-spacing: 5px;
		text-align: center;
		color: #ffcc45;
	}
	.pair form {
		display: grid;
		gap: 8px;
	}
	.pair input {
		color: #112237;
	}
	.pair button {
		padding: 10px;
		font-size: 15px;
	}
	aside img {
		width: min(26vh, 220px);
		justify-self: center;
		background: white;
		padding: 8px;
	}
	aside input {
		min-width: 0;
		padding: 8px;
	}
	.tag.thrower {
		background: #9f3205;
		border-color: #ffb739;
	}
	.grenade-warning {
		position: absolute;
		bottom: 22%;
		left: 50%;
		transform: translateX(-50%);
		background: #441207e8;
		color: #fff5d3;
		border-left: 5px solid #ffad27;
		padding: 8px 14px;
		font-size: clamp(14px, 2.3vw, 21px);
		white-space: nowrap;
	}
	.wave {
		position: absolute;
		top: calc(4% + 52px);
		left: 3%;
		background: #071a2cbb;
		padding: 4px 9px;
	}
	.tag {
		position: absolute;
		transform: translate(-50%, -100%);
		padding: 3px 7px;
		color: white;
		background: #0c2744d9;
		font-size: 12px;
		border-bottom: 2px solid #65caff;
	}
	main {
		box-sizing: border-box;
		overflow: auto;
		justify-content: safe center;
		padding-block: 24px;
	}
	main.compact h1 {
		font-size: min(10vw, 12vh);
	}
	@media (max-height: 560px) {
		main h1 {
			font-size: 12vh;
		}
		main p {
			margin: 6px 0;
		}
		main button {
			padding: 10px 14px;
		}
		main {
			padding-block: 12px;
		}
		.online {
			top: 2%;
		}
	}
	@media (max-width: 600px) {
		.online:not(.battle) {
			top: 6px;
		}
		.lineup {
			max-width: 90vw;
		}
		main {
			padding-top: 48px;
		}
	}
</style>
