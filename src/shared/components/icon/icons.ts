/**
 * 24x24 stroke 아이콘 path 모음 (시안의 SVG path 그대로 사용)
 */
export const ICONS = {
  plus: 'M12 5v14 M5 12h14',
  chevronDown: 'm6 9 6 6 6-6',
  chevronRight: 'm9 6 6 6-6 6',
  back: 'm15 18-6-6 6-6',
  close: 'm6 6 12 12 M18 6 6 18',
  check: 'm5 12 4 4L19 6',
  search: 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  home: 'M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  compass: 'M16.2 7.8l-3 5.4-5.4 3 3-5.4Z M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  list: 'M9 6h12 M9 12h12 M9 18h12 M4 6h.01 M4 12h.01 M4 18h.01',
  chart: 'M3 3v18h18 M7 16v-4 M12 16V8 M17 16v-7',
  backspace: 'M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Z M17 9l-6 6 M11 9l6 6',
  wallet: 'M4 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4Z M4 5v16 M20 10h-5a2 2 0 0 0 0 4h5',
  flag: 'M5 21V4 M5 4h12l-2.5 4L17 12H5',
  ticket: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4Z M14 7v10',
  food: 'M7 3v8 M4 3v5a3 3 0 0 0 6 0V3 M7 11v10 M17 3c-2 0-3 2.5-3 5.5S15 13 17 13v8',
  cafe: 'M4 9h13v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z M17 10h1.5a2.5 2.5 0 0 1 0 5H17 M8 3v3 M12 3v3',
  bag: 'M5 8h14l-1 13H6Z M9 8V7a3 3 0 0 1 6 0v1',
  bus: 'M7 3h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z M5 11h14 M8 21l1-3 M16 21l-1-3 M9 14.5h.01 M15 14.5h.01',
  bed: 'M3 19V6 M3 15h18v4 M21 15v-3a3 3 0 0 0-3-3h-7v6 M7 12h.01',
  more: 'M6 12h.01 M12 12h.01 M18 12h.01',
  edit: 'M4 20h4L19 9l-4-4L4 16Z M14 6l4 4',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0',
} as const

export type IconName = keyof typeof ICONS
