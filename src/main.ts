import '@fontsource/anton/400.css';
import '@fontsource/archivo/400.css';
import '@fontsource/archivo/600.css';
import '@fontsource/archivo/800.css';
import { startGame } from './game/game';
import './ui/mobile.css';
import { setupDevice } from './ui/device';

setupDevice();
startGame();
