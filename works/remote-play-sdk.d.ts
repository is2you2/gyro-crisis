export type Room = {
	peerId: string;
	hostId: string;
	playerNumber: number;
	name?: string;
	rtcConfiguration: RTCConfiguration;
	joinUrls?: string[];
};
export interface Ember {
	request(method: 'open-local' | 'join', params?: unknown): Promise<Room>;
	request(method: string, params?: unknown): Promise<unknown>;
	onEvent(fn: (event: EventMessage) => void): () => void;
	send(to: string, data: unknown): boolean;
	vibrate(pattern: number | number[]): Promise<boolean>;
	qr: { svg(text: string): Promise<string> };
	sensors: { start(): Promise<{ status: string }> };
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
};
export function connectEmberModule(timeoutMs?: number): Promise<Ember>;
