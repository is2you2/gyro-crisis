export type Room = {
	peerId: string;
	hostId: string;
	playerNumber: number;
	name?: string;
	rtcConfiguration: RTCConfiguration;
	joinUrls?: string[];
};
export type Capabilities = {
	parentSecureContext: boolean;
	sensors: { orientation: boolean; motion: boolean };
	screenWakeLock: boolean;
	vibration: boolean;
	notifications: boolean;
	fullscreen: boolean;
};
export type SensorStatus = 'prompt' | 'granted' | 'denied' | 'unsupported' | 'stopped';
export type SensorOptions =
	{ orientation: true; motion?: boolean } | { orientation?: boolean; motion: true };
type Acceleration = { x: number | null; y: number | null; z: number | null };
export interface Ember {
	capabilities(): Promise<Capabilities>;
	request(method: 'open-local' | 'join', params?: unknown): Promise<Room>;
	request(method: string, params?: unknown): Promise<unknown>;
	onEvent(fn: (event: EventMessage) => void): () => void;
	send(to: string, data: unknown): boolean;
	vibrate(pattern: number | number[]): Promise<boolean>;
	qr: { svg(text: string): Promise<string> };
	sensors: {
		start(options?: SensorOptions): Promise<{ status: SensorStatus }>;
		stop(): Promise<unknown>;
	};
	chat: { open(): Promise<unknown>; publish(record: unknown): Promise<unknown> };
	dispose(): void;
}
export type EventMessage = {
	type: string;
	peerId: string;
	from: string;
	data: unknown;
	name?: string;
	message?: string;
	open: boolean;
	text: string;
	rtcConfiguration: RTCConfiguration;
	alpha: number | null;
	beta: number | null;
	gamma: number | null;
	screenAngle: number;
	status: SensorStatus;
	timestamp: number;
	absolute: boolean;
	interval: number;
	acceleration: Acceleration | null;
	accelerationIncludingGravity: Acceleration | null;
	rotationRate: { alpha: number | null; beta: number | null; gamma: number | null } | null;
};
export function connectEmberModule(timeoutMs?: number): Promise<Ember>;
