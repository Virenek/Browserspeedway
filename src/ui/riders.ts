export const RIDERS = [
  { name: 'Czerwony (Ty)', color: '#d62828' },
  { name: 'Niebieski', color: '#1d5fd1' },
  { name: 'Biały', color: '#f5f5f5' },
  { name: 'Żółty', color: '#f7d000' },
];

export const LEVELS = ['Łatwy', 'Średni', 'Trudny'];

export const dot = (i: number) => `<i class="dot" style="background:${RIDERS[i]!.color}"></i>`;
