import core from './core.json';
import desktop from './desktop.json';
import settings from './settings.json';
import chat from './chat.json';
import apps from './apps.json';

const messages = {
  ...core,
  ...desktop,
  ...settings,
  ...chat,
  ...apps,
} as const;

export default messages;
