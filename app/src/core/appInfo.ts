/**
 * The app's identity in one place: the link scheme its notifications and widgets open, and the ID
 * Health Connect and Apple Health know it by. `appInfo.test.ts` keeps these in step with app.json.
 */
export const APP_NAME = 'Mixed Movement Fitness';
export const APP_SCHEME = 'metakaitrain';
export const APP_LINK = `${APP_SCHEME}://`;
/** Android package and iOS bundle identifier. */
export const APP_ID = 'com.tfthushaar.metakaitrain';

/** A link that opens a screen of this app, e.g. appLink('log-food'). */
export const appLink = (path = '') => `${APP_LINK}${path}`;
