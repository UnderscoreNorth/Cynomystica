export type Player = {
	username: string;
	wish: string;
	wins: number;
	losses: number;
	lastOpponent: string | null;
	reversed_wish: string;
};

export type ReversalPrompt = {
	loser: string;
	winner: string;
	wish: string;
	asAdmin: boolean;
};

export type BattlePlayer = {
	name: string;
	lives: number;
};

export type Battle = {
	id: number;
	round: string;
	startDay: number;
	endDay?: number;
	ticks: number;
	players: [BattlePlayer, BattlePlayer];
	winner?: string;
	dateCreated: Date;
};

export type GameState = {
	gameStarted: boolean;
	currentDay: number;
	currentRound: number;
	champion: string | null;
	championDay: number | null;
	registrationOpen: boolean;
};
