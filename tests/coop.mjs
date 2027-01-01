// Run against a local dev server with Playwright installed.
// This test substitutes the Ember parent only. The SDK, ICE negotiation,
// data channels, GLBs and game code are the production implementations.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin = process.env.GAME_URL ?? 'http://127.0.0.1:8100';
const b = await chromium.launch({
	channel: 'chromium',
	headless: !process.env.DISPLAY,
	args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl'],
});
try {
	const p = await b.newPage({ viewport: { width: 1400, height: 820 }, deviceScaleFactor: 0.3 });
	p.setDefaultTimeout(60000);
	const errors = [];
	p.on('pageerror', (e) => {
		errors.push(e.message);
		console.log(e.message);
	});
	p.on('console', (e) => {
		if (e.type() === 'error' || e.text().startsWith('signal')) console.log(e.text().slice(0, 180));
	});
	await p.route(origin + '/test-host', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }),
	);
	await p.goto(origin + '/test-host');
	await p.evaluate(() => {
		const ports = new Map();
		window.sensorRequests = [];
		window.chat = [];
		window.vibrations = [];
		window.opened = [];
		window.eventTo = (id, event) => ports.get(id)?.postMessage({ type: 'event', event });
		window.addEventListener('message', (e) => {
			if (e.data?.scope !== 'ember.remote-play' || e.data.type !== 'ready') return;
			const frame = [...document.querySelectorAll('iframe')].find((f) => f.contentWindow === e.source);
			const peerId = frame.name,
				{ port1, port2 } = new MessageChannel();
			ports.set(peerId, port1);
			port1.onmessage = ({ data: { id, method, params } }) => {
				let value = true;
				if (method === 'capabilities') {
					if (peerId === 'guest')
						return port1.postMessage({ type: 'response', id, error: 'Unknown operation' });
					value = { sensors: { orientation: peerId !== 'pad2', motion: true }, vibration: true };
				}
				if (method === 'sensors:start') {
					window.sensorRequests.push([peerId, params]);
					value = { status: 'granted' };
				}
				if (method === 'send') console.log('signal', peerId, params.data.type);
				if (method === 'open-local' || method === 'join') {
					value = {
						peerId,
						hostId: 'host',
						name: peerId,
						playerNumber: ports.size,
						rtcConfiguration: { iceServers: [] },
					};
					if (method === 'open-local') {
						window.join = params.url;
						value.joinUrls = [location.origin + '/invite/' + params.roomId];
					} else window.eventTo('host', { type: 'rp:participant-joined', peerId, name: peerId });
				}
				if (method === 'send')
					window.eventTo(params.to, { type: 'rp:data', from: peerId, data: params.data });
				if (method === 'qr:svg') value = '<svg xmlns="http://www.w3.org/2000/svg"/>';
				if (method === 'vibrate') window.vibrations.push([peerId, params.pattern]);
				if (method === 'chat:open') {
					window.opened.push(peerId);
					window.eventTo(peerId, { type: 'chat-focus', open: true });
				}
				if (method === 'chat:publish') window.chat.push([peerId, params.message]);
				port1.postMessage({ type: 'response', id, value });
			};
			e.source.postMessage({ ...e.data, type: 'connected' }, e.origin, [port2]);
		});
		window.addGame = (name) => {
			const f = document.createElement('iframe');
			f.name = name;
			f.src = name === 'host' ? '/' : window.join;
			f.style = 'width:680px;height:390px;border:none';
			document.body.appendChild(f);
		};
		window.addGame('host');
	});
	const frame = (id) => p.frameLocator('iframe[name="' + id + '"]');
	const host = frame('host');
	await host.getByText('초대 · 1/4').waitFor();
	await host.getByText('초대 · 1/4').click();
	const url = await host.getByLabel('초대 링크').inputValue();
	assert.match(url, /invite\/[a-f0-9]{12}$/);
	await host.getByText('닫기', { exact: true }).click();
	assert.equal(await host.getByRole('button', { name: '채팅' }).count(), 0);
	const posture = host.getByLabel(/기본 엄폐/);
	assert.ok(await posture.isChecked());
	await posture.press('Enter');
	await posture.uncheck();
	await host.locator('main').click({ position: { x: 8, y: 8 } });
	await p.keyboard.press('Enter');
	await p.waitForFunction(() => window.opened.length > 0);
	await p.keyboard.press('Enter');
	await p.evaluate(() => window.eventTo('host', { type: 'chat-focus', open: false }));
	assert.deepEqual(await p.evaluate(() => window.opened), ['host']);
	async function join(id, index) {
		console.log('joining', id);
		await p.evaluate((id) => window.addGame(id), id);
		const g = frame(id);
		await g
			.locator('.slot')
			.nth(index)
			.click({ timeout: 55000 })
			.catch(async (e) => {
				console.log('state', await g.locator('body').innerText());
				throw e;
			});
		await g.getByLabel(/기본 엄폐/).uncheck();
		await g.getByRole('button', { name: /참가 준비|난입하기/ }).click();
		return g;
	}
	const guest = await join('guest', 1);
	await host.getByText('초대 · 2/4').waitFor();
	await guest.getByText(/P2 참가 완료/).waitFor();
	async function issue(pc) {
		await pc.getByText('휴대폰 연결', { exact: true }).click();
		const code = await pc.locator('output').innerText();
		assert.match(code, /^[0-9]{6}$/);
		return code;
	}
	async function pair(id, code) {
		await p.evaluate((id) => window.addGame(id), id);
		const phone = frame(id);
		await phone.getByText('코드 입력', { exact: true }).click();
		await p.frame({ name: id }).evaluate(() => {
			const match = window.matchMedia.bind(window);
			window.matchMedia = (q) => (q === '(pointer:coarse)' ? { matches: true } : match(q));
		});
		await phone.getByLabel('연결 코드').fill(code);
		await phone.getByText('연결하기').click();
		await phone.getByText('연결 해제').waitFor();
		return phone;
	}
	async function drop(id) {
		await p.evaluate((id) => {
			window.eventTo('host', { type: 'rp:peer-left', peerId: id });
			document.querySelector('[name=' + id + ']').remove();
		}, id);
	}
	const first = await issue(host),
		second = await issue(guest);
	assert.notEqual(first, second);
	await pair('pad2', second);
	await guest.getByText('PC 조작 복귀').waitFor();
	const phone = await pair('pad1', first);
	await host.getByText('PC 조작 복귀').waitFor();
	await host.getByText('초대 · 2/4').waitFor();
	assert.deepEqual(await p.evaluate(() => window.sensorRequests), [
		['pad2', { motion: true }],
		['pad1', { orientation: true }],
	]);
	await p.evaluate(() => {
		window.eventTo('pad1', {
			type: 'sensor-orientation',
			alpha: 0,
			beta: 90,
			gamma: 0,
			screenAngle: 90,
		});
		for (const timestamp of [0, 33])
			window.eventTo('pad2', {
				type: 'sensor-motion',
				rotationRate: { beta: 4, gamma: null, alpha: null },
				timestamp,
				screenAngle: 90,
			});
	});
	await guest.getByText('PC 조작 복귀').click();
	await frame('pad2').getByText('코드 입력', { exact: true }).waitFor();
	await drop('pad2');
	await host.getByRole('button', { name: /작전 시작/ }).click();
	await guest.locator('.aim').waitFor();
	await guest.locator('header').getByText(/P2/).waitFor();
	await guest.locator('strong').getByText('43').waitFor();
	await guest.locator('canvas').click({ position: { x: 322, y: 183 } });
	await guest.getByText('8 / 9').waitFor();
	await guest.getByText('000100').waitFor();
	await host.getByText('000000').waitFor();
	await guest.locator('canvas').hover();
	await p.mouse.down({ button: 'right' });
	await guest.getByText('9 / 9').waitFor();
	await p.mouse.up({ button: 'right' });
	await p.keyboard.press('Enter');
	await p.waitForFunction(() => window.opened.includes('guest'));
	await p.evaluate(() => window.eventTo('guest', { type: 'chat-focus', open: false }));
	await p.evaluate(() => window.eventTo('guest', { type: 'chat-send', text: 'ready' }));
	await p.waitForFunction(() => window.chat.length >= 3);
	assert.deepEqual(await p.evaluate(() => window.chat.map((a) => a[1].from)), [2, 2, 2]);
	await host
		.locator('header')
		.getByText(/관전 · P1/)
		.waitFor();
	await phone.locator('.aim').waitFor();
	await phone.locator('canvas').click({ position: { x: 330, y: 190 } });
	await phone.getByText('8 / 9').waitFor();
	await p.waitForFunction(() => window.vibrations.length > 0);
	assert.deepEqual(await p.evaluate(() => window.vibrations), [['pad1', 80]]);
	await drop('pad1');
	await host.getByText('휴대폰 연결', { exact: true }).waitFor();
	await host.locator('canvas').hover();
	await p.mouse.down({ button: 'right' });
	await p.mouse.up({ button: 'right' });
	await host.locator('.aim').waitFor();
	console.log('PASS two concurrent controllers, PC reclaim, phone fire and disconnect');
	const late = await join('late', 2);
	await late.locator('header').getByText(/P3/).waitFor();
	await host.getByText('초대 · 3/4').waitFor();
	const fourth = await join('fourth', 3);
	await fourth.locator('header').getByText(/P4/).waitFor();
	await host.getByText('초대 · 4/4').waitFor();
	await p.evaluate(() => {
		window.eventTo('host', { type: 'rp:peer-left', peerId: 'fourth' });
		document.querySelector('[name=fourth]').remove();
	});
	await host.getByText('초대 · 3/4').waitFor();
	await p.evaluate(() => {
		window.eventTo('host', { type: 'rp:peer-left', peerId: 'late' });
		document.querySelector('[name=late]').remove();
	});
	await host.getByText('초대 · 2/4').waitFor();
	assert.deepEqual(errors, []);
	console.log('PASS invite, host start, guest fire, cover, chat, late join and cleanup');
} finally {
	await b.close();
}
