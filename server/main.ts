import { join } from 'node:path';
import { createApp } from './app';
import { Rooms } from './rooms';
import { fileStore } from './saves';

const port = Number(process.env.PORT ?? 3001);
const savesFolder = process.env.SAVES_FOLDER ?? join(import.meta.dirname, '../saves');

const rooms = new Rooms({ store: fileStore(savesFolder) });
createApp(rooms).listen(port, () => {
  console.log(`Euro Monopoly server is running on http://localhost:${port}`);
  if (rooms.count > 0) console.log(`Loaded ${rooms.count} saved game(s).`);
});
