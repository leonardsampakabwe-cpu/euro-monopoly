import {
  buildingSellPrice, cardById, DEFAULT_SETTINGS, euro, holdingOf, HOTEL_LEVEL, MAX_JAIL_ROLLS, playerById, rentFor, rescueOptions, shareValue, standings, type Game,
} from '../engine';
import { gameData } from '../data';
import { AuctionBlock, CardPicker, Deed, EndRules, JailTicket, Market, RentLadder, Rescue, Trade, WorthRace } from './pictures';
import { FriendJoins, HomeScreen, NameScreen, PieceScreen, RoomScreen } from './friends';
import type { Chapter, Run } from './show';
import {
  BANK, BRUNO, edit, groupOf, idOf, ME, nameOf, newStory, nextPrice, own, parade, place, priceOf, SPOT, stations, streetAt, turnOf, withDice, ZOE,
} from './story';

const { bank, board, cards } = gameData;
const { endTrigger } = DEFAULT_SETTINGS;
const rounds = endTrigger.type === 'turnLimit' ? endTrigger.rounds : 30;
const cashIn = (game: Game, id: string) => playerById(game.state, id).cash;
const cardWith = (type: string) => cards.chance.find(({ effect }) => effect.type === type)!;

const welcome: Chapter = {
  title: 'Welcome aboard', name: 'Welcome', lines: 6,
  async play(run) {
    run.setGame(parade());
    run.look({ at: [SPOT.go], zoom: 2.1 });
    await run.say('Hello, traveller! I am Rex, your tour guide. I am 66 million years old, and I have never missed a turn.', 'happy');
    run.look();
    run.setGame(edit(run.game, (state) => {
      const goals = [12, 3, 16, 24, 8, 35, 28, 20];
      state.players.forEach((player, index) => { player.position = goals[index]!; });
    }));
    run.sound('whoosh');
    await run.say('This is Europe. Ships sail, horses run and rockets fly from city to city.', 'wow');
    await run.wait(1200);
    run.setGame(newStory(run.piece));
    run.purses(true);
    await run.say(`Today it is you against Zoe and Bruno. Everyone starts with ${euro(bank.startingCash)}.`, 'calm');
    await run.say('Buy cities. Build hotels. Take money from your friends. Nicely, of course.', 'sly');
    run.sound('coin');
    await run.say('The richest player at the end wins. Ready? Let us go!', 'happy');
  },
};

const rolling: Chapter = {
  title: 'Roll, move and buy', name: 'Roll and buy', lines: 9,
  async play(run) {
    const { first, second } = SPOT;
    run.setGame(newStory(run.piece));
    run.purses(true);
    run.look();
    await run.ask('It is your turn. Throw the dice!', { roll: 'Roll dice' });
    await run.roll([2, 4], withDice);
    await run.say(`Two plus four is six. Hello, ${nameOf(first)}! Nobody owns it yet.`, 'happy');
    run.picture(<Deed spot={first} />);
    const answer = await run.ask(`It costs ${euro(priceOf(first))}. Do you want it?`, { buy: `Buy for ${euro(priceOf(first))}`, no: 'No, thank you' });
    if (answer === 'no') await run.say('Careful! If you say no, the others can buy it in an auction. For this lesson, I press Buy for you.', 'sly');
    run.picture(null);
    run.act(ME, { type: 'buyProperty' });
    run.coins(ME, BANK);
    await run.wait(700);
    run.sound('thud');
    await run.say(`Boom! That is your flag. ${nameOf(first)} is yours now.`, 'happy');
    run.setGame(edit(run.game, (state) => turnOf(state, BRUNO)));
    run.look();
    await run.say('And look who is coming. Bruno rolls the dice.', 'sly');
    await run.roll([5, 1], withDice);
    run.coins(BRUNO, ME, 3);
    await run.say(`He landed on your city, so he pays you rent. ${euro(rentFor(run.game, streetAt(first), 6))}. Wow. Almost an ice cream.`, 'sly');
    await run.say('Do not worry. Soon we will make that number much bigger.', 'calm');
    run.setGame(edit(run.game, (state) => {
      turnOf(state, ME);
      place(state, { [ME]: 34 });
      own(state, ME, [second]);
    }));
    run.look();
    await run.say('You travel around the board again and again. Watch what happens when you pass GO.', 'calm');
    await run.roll([4, 5], withDice);
    run.coins(BANK, ME, 10);
    await run.say(`The Bank gives you ${euro(bank.goSalary)}! Every time you pass GO or land on it.`, 'wow');
  },
};

const doubles: Chapter = {
  title: 'Doubles: lucky, lucky, oops', name: 'Doubles', lines: 7,
  async play(run) {
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: SPOT.freeParking, [ZOE]: 5, [BRUNO]: 33 });
      own(state, ME, [SPOT.first, SPOT.red]);
      turnOf(state, ME);
    }));
    run.purses(true);
    run.look();
    await run.ask('Two dice with the same number are called doubles. Try it!', { roll: 'Roll dice' });
    await run.roll([3, 3], withDice);
    await run.say(`Doubles! And look: you do not move at all. You stay right here on ${nameOf(SPOT.freeParking)}.`, 'happy');
    await run.ask('But you may roll again.', { roll: 'Roll again' });
    await run.roll([2, 2], withDice);
    await run.say('Doubles again! You are on fire! And still parked.', 'wow');
    await run.ask('One more time. What could go wrong?', { roll: 'Roll again' }, { mood: 'sly' });
    run.look();
    await run.roll([4, 4], withDice);
    run.jailBars(true);
    run.sound('sad');
    await run.say('Three doubles in a row. Nobody is that lucky, says the police. Straight to jail!', 'wow');
    run.look({ at: [SPOT.jail], zoom: 2.3 });
    await run.say('So: with doubles you stay and roll again. Without doubles you move. Three doubles in a row, and you go to jail.', 'calm');
  },
};

const jail: Chapter = {
  title: 'How to get out of jail', name: 'Jail', lines: 15,
  async play(run) {
    const ticket = cardWith('getOutOfJail').id;
    const inJail = () => edit(newStory(run.piece), (state) => {
      place(state, { [ME]: SPOT.jail, [ZOE]: 27, [BRUNO]: 1 });
      own(state, ME, [SPOT.eastStation, SPOT.lisbon]);
      turnOf(state, ME);
      const me = playerById(state, ME);
      Object.assign(me, { inJail: true, cash: 900, jailCards: [ticket] });
      state.decks.chance = state.decks.chance.filter((id) => id !== ticket);
    });
    const close = () => {
      run.setGame(inJail());
      run.picture(null);
      run.look({ at: [SPOT.jail], zoom: 2.1 });
      run.jailBars(true);
    };
    close();
    run.purses(true);
    await run.say('Welcome to jail. The soup is cold and the beds are small. Let us get you out.', 'sad');
    const fine = euro(bank.jailFine);
    const ways: Record<string, string> = { roll: 'Try my luck with the dice', pay: `Pay ${fine}`, card: 'Use a jail card' };
    let text = 'When it is your turn, there are three ways out. Which one do you want to see?';
    while (Object.keys(ways).length > 0) {
      const way = await run.ask(text, { ...ways, ...(Object.keys(ways).length < 3 && { on: 'I know enough' }) }, { mood: 'calm' });
      if (way === 'on') break;
      delete ways[way];
      if (way === 'roll') await tryDice(run);
      if (way === 'pay') {
        run.act(ME, { type: 'payJailFine' });
        run.coins(ME, BANK, 4);
        run.jailBars(false);
        await run.say(`${fine}, and the door opens. Fast and easy.`, 'happy');
      }
      if (way === 'card') {
        run.picture(<JailTicket />);
        run.sound('flip');
        await run.say('This is a Get Out of Jail Free card. You can draw one from the cards on the board.', 'happy');
        run.picture(null);
        run.act(ME, { type: 'useJailCard' });
        run.jailBars(false);
        await run.say('It works one time. Then it goes back under the pile.');
      }
      if (Object.keys(ways).length > 0) close();
      text = 'You are out! But let us pretend it happened again. Want to see another way?';
    }

    run.picture(null);
    run.jailBars(false);
    run.setGame(edit(inJail(), (state) => { playerById(state, ME).inJail = false; }));
    await run.say('But do not run yet! Doubles, money or a card only open the door. You stay here until your next turn, and then you roll and move.', 'calm');

    run.setGame(edit(inJail(), (state) => {
      place(state, { [ME]: 21, [ZOE]: SPOT.jail });
      playerById(state, ME).inJail = false;
      playerById(state, ZOE).inJail = true;
      turnOf(state, ZOE);
    }));
    run.look();
    run.jailBars(true);
    run.picture(<JailTicket />);
    const everything = cashIn(run.game, ZOE);
    const price = await run.ask('Now Zoe is in jail, and you have the card. You can sell it for any price. How much?', {
      50: euro(50), 400: euro(400), [everything]: 'All her money',
    }, { mood: 'sly' });
    run.act(ME, {
      type: 'offerTrade', toId: ZOE, give: { cash: 0, tileIds: [], jailCards: 1 }, get: { cash: Number(price), tileIds: [], jailCards: 0 },
    });
    run.act(ZOE, { type: 'acceptOffer', offerId: run.game.state.offers[0]!.id });
    run.coins(ZOE, ME, 12);
    run.picture(null);
    run.act(ZOE, { type: 'useJailCard' });
    run.jailBars(false);
    await run.say(price === '50' ? 'Zoe says yes at once. What a kind seller you are!' : 'And Zoe says yes! She really hates that soup.', 'happy');
    await run.say('Of course, a real player can also say no.', 'sly');
  },
};

async function tryDice(run: Run): Promise<void> {
  const throws: [number, number][] = [[1, 2], [6, 3], [4, 4]];
  await run.ask(`You have ${MAX_JAIL_ROLLS} chances to roll doubles, all in the same turn.`, { roll: 'Roll for doubles' });
  for (const [index, dice] of throws.entries()) {
    const isLast = index === MAX_JAIL_ROLLS - 1;
    await run.roll(dice, withDice, () => { if (isLast) run.jailBars(false); });
    if (isLast) break;
    const left = MAX_JAIL_ROLLS - 1 - index;
    await run.ask(left > 1 ? 'No doubles. Two chances left.' : 'No again! One last chance. I cannot look.', { roll: 'Roll for doubles' }, { mood: 'sad' });
  }
  await run.say('Double four! The door is open!', 'happy');
  await run.say(`Without doubles on your last chance, you have to pay ${euro(bank.jailFine)}. Then you are out too.`, 'calm');
}

const auction: Chapter = {
  title: 'Going once, going twice', name: 'Auction', lines: 19,
  async play(run) {
    const spot = SPOT.dearest;
    const id = idOf(spot);
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 12, [ZOE]: 22, [BRUNO]: 32 });
      turnOf(state, BRUNO);
    }));
    run.purses(true);
    run.look();
    await run.say('Bruno rolls the dice.', 'calm');
    await run.roll([3, 4], withDice);
    await run.say(`${nameOf(spot)}, the most expensive city! It costs ${euro(priceOf(spot))}. And Bruno says: too much for me.`, 'wow');
    run.act(BRUNO, { type: 'declineProperty' });
    run.sound('gavel');
    run.picture(<AuctionBlock />);
    await run.say('So there is an auction. Bruno said no, so he cannot bid. It is you against Zoe!', 'sly');

    const limit = Math.round(priceOf(spot) * 0.8);
    const auctionOf = () => (run.game.state.phase.type === 'auction' ? run.game.state.phase : null);
    let text = 'You start. The highest bid gets the city.';
    for (let now = auctionOf(); now; now = auctionOf()) {
      if (now.bidders[0] === ME) {
        const bids = [10, 50, 100].map((more) => now!.highBid + more).filter((bid) => bid <= cashIn(run.game, ME));
        // Whole numbers would come first in an object, so these get a letter.
        const answer = await run.ask(text, { ...Object.fromEntries(bids.map((bid) => [`b${bid}`, `Bid ${euro(bid)}`])), pass: 'Pass' }, { mood: 'sly' });
        if (answer === 'pass') run.act(ME, { type: 'passBid' });
        else run.act(ME, { type: 'bid', amount: Number(answer.slice(1)) });
        run.sound('gavel');
      } else {
        await run.wait(900);
        const next = now.highBid === 0 ? 1 : now.highBid + 20;
        if (next > limit) {
          run.act(ZOE, { type: 'passBid' });
        } else {
          run.act(ZOE, { type: 'bid', amount: next });
          run.sound('gavel');
          text = `Zoe bids ${euro(next)}. And you?`;
        }
      }
    }
    const winner = holdingOf(run.game.state, id).ownerId!;
    const paid = bank.startingCash - cashIn(run.game, winner);
    run.picture(null);
    run.look({ at: [spot], zoom: 1.8 });
    run.coins(winner, BANK, 10);
    run.sound('fanfare');
    if (winner === ME) {
      await run.say(paid < priceOf(spot)
        ? `Sold! ${nameOf(spot)} is yours for ${euro(paid)}. That is ${euro(priceOf(spot) - paid)} cheaper than normal.`
        : `Sold for ${euro(paid)}! You really, really wanted ${nameOf(spot)}.`, 'happy');
    } else {
      await run.say(paid === 1 ? `Zoe gets ${nameOf(spot)} for one euro! One! Never pass too soon.` : `Zoe gets ${nameOf(spot)} for ${euro(paid)}.`, paid === 1 ? 'wow' : 'calm');
    }
    run.look();
    await run.say('With only two players left there are no auctions. Then a city you do not buy stays with the Bank, for the full price.', 'calm');

    // The Bank holds one itself.
    const offered = SPOT.dearest;
    const startPrice = priceOf(offered);
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 12, [ZOE]: 22, [BRUNO]: 32 });
      turnOf(state, ME);
      state.phase = { type: 'auctionInvite', tileId: idOf(offered), startPrice, waiting: [ME, ZOE, BRUNO], joined: [] };
    }));
    run.sound('gavel');
    run.look({ at: [offered], zoom: 1.8 });
    await run.say(`Surprise! Later in the game, the Bank sometimes auctions a city that nobody owns. Today: ${nameOf(offered)}!`, 'wow');
    run.look();
    run.picture(<AuctionBlock />);
    await run.say(`The bidding starts at the normal price, ${euro(startPrice)}. So no cheap tricks!`, 'sly');
    const joins = await run.ask('Everyone may choose: join, or skip it. What do you do?', { join: 'Join the auction', skip: 'No thanks' }, { mood: 'calm' });
    run.act(ME, { type: joins === 'join' ? 'joinAuction' : 'skipAuction' });
    run.act(BRUNO, { type: 'skipAuction' });
    if (joins === 'join') {
      run.act(ZOE, { type: 'joinAuction' });
      run.act(ME, { type: 'bid', amount: startPrice });
      run.act(ZOE, { type: 'passBid' });
      run.picture(null);
      run.coins(ME, BANK, 10);
      run.sound('fanfare');
      await run.say(`Zoe joins too. You bid ${euro(startPrice)}, and she gives up. ${nameOf(offered)} is yours!`, 'happy');
    } else {
      run.picture(null);
      await run.say('Bruno skips it too. Then Zoe would be alone, so there is no auction.', 'calm');
    }
    await run.say('Remember: nobody can be alone in an auction. At least two players must join.', 'calm');
  },
};

const building: Chapter = {
  title: 'Houses and hotels', name: 'Build', lines: 13,
  async play(run) {
    const spot = SPOT.first;
    const street = streetAt(spot);
    const level = () => holdingOf(run.game.state, street.id).level;
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 17, [ZOE]: 29, [BRUNO]: 0 });
      own(state, ME, [spot]);
      turnOf(state, BRUNO);
    }));
    run.purses(true);
    run.look();
    await run.say(`Remember the ${euro(street.rents[0]!)} from ${street.name}? Time to fix that.`, 'sly');
    await run.say('You can build on every city you own, whenever you want. Even when it is not your turn. And you do not need the whole color.', 'calm');
    run.look({ at: [spot - 2], zoom: 1.75 });
    await run.ask(`Tap ${street.name} on the board.`, {}, { tap: spot });
    run.picture(<Deed spot={spot} />, true);
    while (level() < HOTEL_LEVEL) {
      const left = HOTEL_LEVEL - level();
      const answer = await run.ask(
        level() === 0 ? `One house costs ${euro(street.houseCost)}. Or go straight to the hotel!` : `Now the rent is ${euro(street.rents[level()]!)}. More?`,
        {
          one: left === 1 ? `Hotel for ${euro(street.houseCost)}` : `One house, ${euro(street.houseCost)}`,
          ...(left > 1 && { all: `Straight to the hotel, ${euro(street.houseCost * left)}` }),
        },
        { mood: 'happy' },
      );
      run.act(ME, { type: 'build', tileId: street.id, levels: answer === 'all' ? left : 1 });
      run.coins(ME, BANK, 4);
      await run.wait(850);
      run.sound('thud');
      if (level() === HOTEL_LEVEL) await run.wait(700);
    }
    await run.say(`A hotel! The rent went from ${euro(street.rents[0]!)} to ${euro(street.rents[HOTEL_LEVEL]!)}. I love this job.`, 'wow');
    run.picture(null);
    run.look();
    await run.say('And here comes Bruno. He looks so happy. Poor Bruno.', 'sly');
    await run.roll([2, 4], withDice);
    run.coins(BRUNO, ME, 16);
    run.sound('fanfare');
    await run.say(`${euro(street.rents[HOTEL_LEVEL]!)}! Now that is an ice cream.`, 'happy');

    const group = groupOf(spot);
    run.setGame(edit(run.game, (state) => {
      own(state, ME, group);
      place(state, { [BRUNO]: 13 });
      state.lastRoll = null;
    }));
    run.look({ at: group, zoom: 1.7 });
    run.sound('thud');
    await run.say(`One more trick. Own all cities of one color, and the empty ones charge double rent.`, 'calm');
    await run.say(`But hurry. The Bank has only ${bank.houses} houses and ${bank.hotels} hotels. When they are gone, they are gone.`, 'wow');
    await run.say('Need money later? The Bank buys your buildings back for half the price.', 'calm');
  },
};

const surprises: Chapter = {
  title: 'Trains, cards and taxes', name: 'Cards', lines: 10,
  async play(run) {
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 2, [ZOE]: 21, [BRUNO]: 33 });
      turnOf(state, ME);
      state.players[0]!.cash = 1100;
    }));
    run.purses(true);
    run.look();
    run.picture(<RentLadder spots={stations} rents={board.stationRents} />);
    await run.say('Stations are for collectors. The more you own, the more each one pays.', 'calm');
    for (const [index, station] of stations.entries()) {
      run.setGame(edit(run.game, (state) => own(state, ME, [station])));
      run.sound('coin');
      await run.wait(index === stations.length - 1 ? 1100 : 750);
    }
    await run.say(`All four? Then every visit costs ${euro(board.stationRents.at(-1)!)}. Choo choo!`, 'happy');
    run.picture(null);
    const [one, both] = board.utilityMultipliers;
    await run.say(`The two companies are about luck. The rent is ${one} times the dice. If you own both, ${both} times.`, 'calm');

    const { chance } = SPOT;
    run.setGame(edit(run.game, (state) => place(state, { [ME]: chance })));
    run.look({ at: [chance], zoom: 1.6 });
    await run.say('On Chance and Community Chest you draw a card. It can be good. It can be terrible.', 'sly');
    const drawn = [cardWith('collect'), cardWith('payEachPlayer'), cardWith('moveTo')];
    // The card that sends you to GO comes first in the pile. A trip to the dearest city is more fun.
    drawn[2] = cards.chance.find(({ effect }) => effect.type === 'moveTo' && effect.tileId === idOf(SPOT.dearest)) ?? drawn[2]!;
    run.picture(<CardPicker cards={drawn.map((card) => card.text)} />);
    const picked = Number(await run.ask('Pick one. Trust your feelings!', {}, { inPicture: ['0', '1', '2'] }));
    const card = drawn[picked]!;
    run.picture(<CardPicker cards={drawn.map(({ text }) => text)} picked={picked} />);
    run.sound('flip');
    await run.wait(700);
    await run.say(card.text, card.effect.type === 'payEachPlayer' ? 'sad' : 'happy');
    run.picture(null);
    run.look();
    await drawNow(run, card.id);
    if (card.effect.type === 'collect') await run.say('Free money! You have good feelings.', 'happy');
    else if (card.effect.type === 'payEachPlayer') await run.say('Ouch. Being important is expensive.', 'sad');
    else await run.say('A free trip! Enjoy the view.', 'happy');

    run.setGame(edit(run.game, (state) => { place(state, { [ME]: 0 }); turnOf(state, ME); }));
    run.look();
    await run.wait(900);
    await run.roll([1, 3], withDice);
    run.coins(ME, BANK, 8);
    await run.say(`And of course, taxes. ${euro(priceOf(SPOT.incomeTax))} for the Bank. I am extinct, and I still pay taxes.`, 'sad');
  },
};

/** Lets the real rules carry out this card. The dice stay where they are, because the piece is already there. */
async function drawNow(run: Run, cardId: string): Promise<void> {
  const before = withDice(edit(run.game, (state) => {
    turnOf(state, ME);
    place(state, { [ME]: SPOT.chance - 5 });
    state.decks.chance = [cardId, ...state.decks.chance.filter((id) => id !== cardId)];
  }), [2, 3]);
  const purse = cashIn(before, ME);
  run.setGame(before);
  run.act(ME, { type: 'rollDice' });
  run.setGame(edit(run.game, (state) => Object.assign(state, { rolls: [], rollCount: before.state.rollCount, lastRoll: null, lastCardId: null })));
  const change = cashIn(run.game, ME) - purse;
  if (change > 0) run.coins(BANK, ME, 5);
  if (change < 0) for (const other of [ZOE, BRUNO]) run.coins(ME, other, 4);
  if (cardById(run.game, cardId).effect.type === 'moveTo') await run.wait(3400);
}

const market: Chapter = {
  title: 'The stock market', name: 'Shares', lines: 11,
  async play(run) {
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 20, [ZOE]: SPOT.dearest, [BRUNO]: 5 });
      own(state, BRUNO, [SPOT.green]);
      turnOf(state, ME);
      const [price] = state.priceHistory as [number];
      state.priceHistory = [price, price, price];
    }));
    run.purses(true);
    run.look();
    run.picture(<Market />);
    await run.say('Now my favorite part. This game has a stock market!', 'happy');
    await run.say('When players pay the Bank, half of that money goes into the market. More money in, higher price.', 'calm');
    const all = cashIn(run.game, ME);
    const amount = Number(await run.ask('How much do you want to invest?', { 100: euro(100), 500: euro(500), [all]: `Everything, ${euro(all)}` }, { mood: 'sly' }));
    run.act(ME, { type: 'buyShares', amount });
    run.coins(ME, BANK, 8);
    const { shares } = playerById(run.game.state, ME);
    await run.say(amount === all ? 'Everything? You are crazy. I like you.' : `Good. You own ${shares.toFixed(1)} shares now. Watch the line.`, amount === all ? 'wow' : 'happy');

    run.setGame(edit(run.game, (state) => {
      turnOf(state, ZOE);
      state.phase = { type: 'buyDecision', tileId: idOf(SPOT.dearest) };
    }));
    run.act(ZOE, { type: 'buyProperty' });
    run.setGame(nextPrice(run.game));
    run.coins(ZOE, BANK, 8);
    await run.say(`Zoe buys ${nameOf(SPOT.dearest)}. The price goes up!`, 'happy');
    run.act(BRUNO, { type: 'build', tileId: idOf(SPOT.green), levels: HOTEL_LEVEL });
    run.setGame(nextPrice(run.game));
    run.coins(BRUNO, BANK, 12);
    await run.say(`Bruno builds a hotel in ${nameOf(SPOT.green)}. Up again! They spend, and you get richer.`, 'wow');
    const value = shareValue(run.game.state, shares);
    const answer = await run.ask(`Your ${euro(amount)} is now worth ${euro(value)}. What do you do?`, { sell: `Sell for ${euro(value)}`, keep: 'Keep them' }, { mood: 'sly' });
    if (answer === 'sell') {
      run.act(ME, { type: 'sellShares', shares: 'all' });
      run.coins(BANK, ME, 12);
      await run.say(`${euro(value - amount)} profit, and you did not even move your piece!`, 'happy');
    } else {
      await run.say('Nerves of steel! Shares also count when we look for the winner.', 'happy');
    }
    await run.say('The price can fall too, when the Bank runs low and has to pay out of the market.', 'calm');
    await run.say('And you never have to wait. Buy and sell whenever you like, even when it is not your turn. Just like building!', 'happy');
  },
};

const deals: Chapter = {
  title: 'Loans and deals', name: 'Loans', lines: 8,
  async play(run) {
    const { first, lisbon, orange } = SPOT;
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 22, [ZOE]: 8, [BRUNO]: 36 });
      own(state, ME, [first, lisbon]);
      own(state, ZOE, [orange]);
      turnOf(state, ME);
      playerById(state, ME).cash = 40;
    }));
    run.purses(true);
    run.look();
    await run.say(`Oh dear. You have ${euro(40)} left. Time for a loan.`, 'sad');
    await run.say('The Bank lends you as much as your cities cost together. Borrow and pay back whenever you like, even when it is not your turn.', 'calm');
    const loan = 200;
    const back = loan + Math.ceil(loan / 10);
    const guess = await run.ask(`Quick question. You borrow ${euro(loan)}. The Bank wants 10 percent extra, once. How much do you pay back?`, {
      a200: euro(loan), a220: euro(back), a2000: euro(loan * 10),
    }, { mood: 'sly' });
    const right = guess === 'a220';
    run.sound(right ? 'right' : 'wrong');
    run.act(ME, { type: 'borrow', amount: loan });
    run.coins(BANK, ME, 6);
    await run.say(right ? `Yes! ${euro(back)}, and it never gets more than that.` : `Not quite. It is ${euro(back)}, and it never gets more than that.`, right ? 'happy' : 'calm');
    run.act(ME, { type: 'offerLoan', lenderId: ZOE, borrowerId: ME, amount: 100, collateralTileId: idOf(first) });
    run.act(ZOE, { type: 'acceptOffer', offerId: run.game.state.offers[0]!.id });
    run.coins(ZOE, ME, 5);
    await run.say('Friends can lend you money too, without anything extra. That is what friends are for.', 'happy');
    run.look({ at: [first], zoom: 1.8 });
    await run.say(`But Zoe can ask for a guarantee, like ${nameOf(first)}. If you go bankrupt, she gets it.`, 'sly');

    run.look({ at: groupOf(orange), zoom: 1.5 });
    const give = { cash: 0, tileIds: [idOf(lisbon)], jailCards: 0 };
    const get = { cash: 60, tileIds: [idOf(orange)], jailCards: 0 };
    run.picture(<Trade give={give} get={get} />);
    await run.ask('You can also trade cities, money and jail cards. Zoe likes this one. Do you?', { yes: 'Deal!' }, { mood: 'calm' });
    run.act(ME, { type: 'offerTrade', toId: ZOE, give, get });
    run.act(ZOE, { type: 'acceptOffer', offerId: run.game.state.offers[0]!.id });
    run.picture(null);
    run.coins(ZOE, ME, 4);
    run.sound('thud');
    await run.say('Look, the flags change places! A deal only happens when both players say yes.', 'happy');
  },
};

const trouble: Chapter = {
  title: 'Help, I cannot pay!', name: 'Trouble', lines: 9,
  async play(run) {
    const { first, orange, green } = SPOT;
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 24, [ZOE]: 2, [BRUNO]: 12 });
      own(state, ME, [first, SPOT.lisbon]);
      own(state, ME, [orange], HOTEL_LEVEL);
      own(state, BRUNO, [green], HOTEL_LEVEL);
      turnOf(state, ME);
      playerById(state, ME).cash = 750;
    }));
    run.act(ME, { type: 'buyShares', amount: 400 });
    run.purses(true);
    run.look();
    await run.say('Sometimes you land where you do not want to land.', 'sad');
    await run.roll([3, 4], withDice);
    const debt = run.game.state.debts[0]!;
    run.sound('sad');
    await run.say(`Bruno's hotel in ${nameOf(green)}! You owe him ${euro(debt.amount)}, and you have ${euro(cashIn(run.game, ME))}.`, 'wow');
    run.picture(<Rescue owed={debt.amount} />);
    let text = 'No panic. The game shows you every way to get money. Fill the bar!';
    while (cashIn(run.game, ME) < debt.amount) {
      const missing = debt.amount - cashIn(run.game, ME);
      const ways = rescueOptions(run.game, ME);
      const loan = Math.min(ways.maxBankLoan, missing);
      const deed = ways.deeds.find(({ tileId }) => tileId === idOf(first));
      const answer = await run.ask(text, {
        ...(ways.sharesValue > 0 && { shares: `Sell shares, +${euro(ways.sharesValue)}` }),
        ...(ways.buildings.length > 0 && { hotel: `Sell the hotel, +${euro(buildingSellPrice(streetAt(orange), HOTEL_LEVEL))}` }),
        ...(loan > 0 && { loan: `Borrow from the Bank, +${euro(loan)}` }),
        ...(loan === 0 && deed && { deed: `Sell ${nameOf(first)}, +${euro(deed.value)}` }),
      }, { mood: 'calm' });
      if (answer === 'shares') run.act(ME, { type: 'sellShares', shares: 'all' });
      if (answer === 'hotel') run.act(ME, { type: 'sellBuildings', tileId: idOf(orange), levels: HOTEL_LEVEL });
      if (answer === 'loan') run.act(ME, { type: 'borrow', amount: loan });
      if (answer === 'deed') run.act(ME, { type: 'sellDeed', tileId: idOf(first) });
      run.coins(BANK, ME, 7);
      text = 'Good. Keep going!';
    }
    await run.wait(700);
    await run.ask('You did it! Now give Bruno his money.', { pay: `Pay ${euro(debt.amount)}` }, { mood: 'happy' });
    run.picture(null);
    run.act(ME, { type: 'payDebt' });
    run.coins(ME, BRUNO, 14);
    await run.say('Saved! You are poor, but you are still in the game.', 'happy');
    await run.say('Only when nothing helps any more are you bankrupt. Then you are out, and the player you owe gets what you have left.', 'calm');
  },
};

const winning: Chapter = {
  title: 'Who wins?', name: 'Winning', lines: 7,
  async play(run) {
    const { first, second, orange, dearest } = SPOT;
    run.setGame(edit(newStory(run.piece), (state) => {
      place(state, { [ME]: 19, [ZOE]: 9, [BRUNO]: 38 });
      own(state, ME, [first], HOTEL_LEVEL);
      own(state, ME, [orange], 2);
      own(state, ZOE, [second]);
      own(state, BRUNO, [dearest], HOTEL_LEVEL);
      turnOf(state, ME);
      Object.assign(playerById(state, ME), { cash: 750 });
      Object.assign(playerById(state, ZOE), { cash: 1250 });
      Object.assign(playerById(state, BRUNO), { cash: 90, bankPrincipalOwed: 400, bankInterestOwed: 40 });
    }));
    run.act(ME, { type: 'buyShares', amount: 400 });
    run.purses(true);
    run.look();
    run.picture(<EndRules />);
    await run.say(`Normally the game ends after ${rounds} rounds. But you can choose another ending before you start.`, 'calm');
    run.picture(<WorthRace shown={false} />);
    await run.say('Then everything counts. Money, shares, cities and buildings. And what you still owe goes off again.', 'calm');
    const [best] = standings(run.game);
    const guess = await run.ask('Look closely. Who is the richest?', { [ME]: 'Me!', [ZOE]: 'Zoe', [BRUNO]: 'Bruno' }, { mood: 'sly' });
    run.picture(<WorthRace shown />);
    run.sound(guess === best!.playerId ? 'right' : 'wrong');
    await run.wait(1900);
    run.sound('fanfare');
    await run.say(guess === best!.playerId
      ? `Correct! You have ${euro(best!.netWorth)} in total.`
      : `Surprise! It is you, with ${euro(best!.netWorth)} in total.`, 'happy');
    await run.say('Zoe has more cash, and Bruno has the big hotel, but also a big loan. So do not only look at the money in the purse!', 'sly');
  },
};

const friends: Chapter = {
  title: 'Play with your friends', name: 'Friends', lines: 14,
  async play(run) {
    run.setGame(parade());
    run.look();
    run.picture(<HomeScreen />);
    let answer = await run.ask('Now the best part: a real game with real friends. Open the game and press Play online.', {}, { inPicture: ['online', 'here'], mood: 'happy' });
    if (answer === 'here') {
      await run.say('That one is for playing together at one computer. Everybody takes turns on the same screen. Also fun!', 'calm');
      await run.ask('But now your friends are far away, so press Play online.', {}, { inPicture: ['online'] });
    }
    run.picture(<NameScreen />);
    answer = await run.ask('Type your name, and press Create a new room.', {}, { inPicture: ['create'], mood: 'calm' });
    run.picture(<RoomScreen guests={0} step="copy" />);
    await run.ask('This is your room. Press Copy invite link.', {}, { inPicture: ['copy'] });
    run.picture(<FriendJoins />);
    run.sound('whoosh');
    await run.say('Send the link to your friends in a message. They open it, type their name, and press Join room.', 'happy');
    run.picture(<RoomScreen guests={1} step="wait" />);
    run.sound('pop');
    await run.say('Look, Zoe is here!', 'wow');
    run.picture(<RoomScreen guests={2} step="wait" />);
    run.sound('pop');
    await run.say('And Bruno. He wants his money back. You can play with up to eight people.', 'sly');
    run.picture(<PieceScreen />);
    await run.ask('Everyone picks a piece. Which one do you want to be?', {}, { inPicture: ['picked'], mood: 'happy' });
    run.picture(<RoomScreen guests={2} step="start" />);
    await run.ask('Everybody ready? You made the room, so you press Start the game.', {}, { inPicture: ['start'], mood: 'happy' });
    run.picture(null);
    run.setGame(newStory(run.piece));
    run.purses(true);
    run.sound('fanfare');
    await run.say('And you are playing! Everyone sees the same board on their own screen.', 'happy');
    await run.say('Two small tips. If the page has been asleep, it needs about a minute to wake up.', 'calm');
    await run.say('And if somebody loses the connection, they open the link again and take their old seat.', 'calm');
    await run.say('That was the tour. Now go and buy Europe!', 'happy');
  },
};

export const chapters: Chapter[] = [
  welcome, rolling, doubles, jail, auction, building, surprises, market, deals, trouble, winning, friends,
];
