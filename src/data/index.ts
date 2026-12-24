import bank from '../../data/bank.json';
import board from '../../data/board.json';
import cards from '../../data/cards.json';
import { parseGameData } from './schema';

export const gameData = parseGameData({ board, cards, bank });
