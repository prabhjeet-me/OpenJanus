import { Routes } from '@angular/router';
import { PageComponent } from './components/page/page.component';

/**
 * One route per page. The path is the output file (`400` -> `400.html`,
 * `''` -> `index.html`), referenced by the `error_pages` preset and `nginx.conf`.
 * Data: `heading` and `lines` are rendered one per line (an empty line leaves a gap),
 * `home` adds a link to the homepage.
 */
export const routes: Routes = [
  {
    path: '',
    component: PageComponent,
    title: 'Welcome',
    data: {
      heading: ['OpenJanus Welcomes You.'],
      lines: [
        'Secure channels open. Systems are online.',
        'The world may never know what happens behind these encrypted walls — but you do.',
        'Every mission starts with a whisper, every operation ends in silence.',
        'Stay sharp, Agent — your next assignment awaits.',
      ],
    },
  },
  {
    path: '400',
    component: PageComponent,
    title: 'Bad Request — Wrong File, Wrong Lead',
    data: {
      heading: ['Bad Request —', 'Wrong File, Wrong Lead'],
      lines: [
        'The system looked at your request, squinted, and said, “That doesn’t make sense.”',
        'Maybe a typo in the case file, maybe the wrong address, maybe just a bad hunch.',
        'Either way, the paperwork didn’t check out, and the server tossed it back across your desk.',
        'Don’t sweat it, detective — clean up the report and try again. Even the best make mistakes when the coffee runs low.',
      ],
    },
  },
  {
    path: '401',
    component: PageComponent,
    title: 'Badge Rejected — You’re Not on the List',
    data: {
      heading: ['Badge Rejected —', 'You’re Not on the List'],
      lines: [
        'You slid your credentials across the desk, but the guard just shook his head. “Not tonight.”',
        'Maybe the password’s wrong, maybe someone tampered with your ID, or maybe this place isn’t meant for your eyes.',
        'The door stays shut, the neon flickers, and the rain starts to fall.',
        'Come back when your clearance checks out — or when you’ve got a better story.',
      ],
    },
  },
  {
    path: '403',
    component: PageComponent,
    title: 'Forbidden',
    data: {
      heading: ['403', 'Restricted Area', 'No Entry Without', 'a Badge.'],
      lines: [
        'You’ve come to the wrong side of town, detective.',
        'The door’s locked, the light flickers, and someone’s watching from the shadows.',
        'There’s something behind this wall — something they don’t want you to see.',
        'You could try knocking again… but I’d keep one hand near the holster.',
      ],
    },
  },
  {
    path: '404',
    component: PageComponent,
    title: 'Missing Page',
    data: {
      heading: ['404', 'The Case of the', 'Missing Page.'],
      lines: [
        'Looks like you have wandered off the path…',
        'The page you’re looking for has vanished without a trace.',
        'Last seen wearing a JSON jacket and a suspicious query string.',
        '',
        'Proceed to the homepage for further investigation.',
      ],
      home: true,
    },
  },
  {
    path: '40x',
    component: PageComponent,
    title: 'An Unexpected Turn in the Investigation',
    data: {
      heading: ['An Unexpected Turn', 'in the Investigation'],
      lines: [
        'Mission parameters rejected.',
        'Security clearance denied, protocol mismatch, or intelligence gap detected.',
        'HQ advises retreat and recalibration before proceeding.',
        'Don’t worry, Agent — the system isn’t saying “no,”',
        'it’s just saying “not like that.”',
      ],
    },
  },
  {
    path: '50x',
    component: PageComponent,
    title: 'Case Closed… by the Server',
    data: {
      heading: ['Case Closed…', 'by the Server.'],
      lines: [
        'Something’s gone wrong behind the scenes…',
        'The server was last seen running smoothly, then—poof—vanished without a trace.',
        'Could be sabotage, could be bad code. Either way, the trail’s gone cold.',
        '',
        'Sit tight while we dust the logs for fingerprints.',
      ],
      home: true,
    },
  },
];
