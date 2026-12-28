const HUE_SECTOR_DEGREES = 60;
const HUE_FULL_TURN = 360;
const HUE_SECTOR_COUNT = 6;
const HUE_BLUE_SECTOR_OFFSET = 4;
const CHANNEL_MAX = 255;
const HEX_RADIX = 16;
const HEX_PATTERN = /^#[\da-f]{3,4}(?:[\da-f]{3,4})?$/i;

export function isHexColor(value: string) {
  return HEX_PATTERN.test(value);
}

function hueOf({
  red,
  green,
  blue,
  max,
  chroma
}: {
  red: number;
  green: number;
  blue: number;
  max: number;
  chroma: number;
}) {
  if (!chroma) {
    return 0;
  }

  if (max === red) {
    return HUE_SECTOR_DEGREES * (((green - blue) / chroma) % HUE_SECTOR_COUNT);
  }

  if (max === green) {
    return HUE_SECTOR_DEGREES * ((blue - red) / chroma + 2);
  }

  return HUE_SECTOR_DEGREES * ((red - green) / chroma + HUE_BLUE_SECTOR_OFFSET);
}

export function hexToHsv(hex: string) {
  const digits = hex.replace("#", "");
  const full = digits.length <= 4 ? digits.replace(/./g, digit => digit + digit) : digits;
  const red = Number.parseInt(full.slice(0, 2), HEX_RADIX) / CHANNEL_MAX;
  const green = Number.parseInt(full.slice(2, 4), HEX_RADIX) / CHANNEL_MAX;
  const blue = Number.parseInt(full.slice(4, 6), HEX_RADIX) / CHANNEL_MAX;

  const max = Math.max(red, green, blue);
  const chroma = max - Math.min(red, green, blue);
  const hue = hueOf({
    red,
    green,
    blue,
    max,
    chroma
  });

  return [hue < 0 ? hue + HUE_FULL_TURN : hue, max ? chroma / max : 0, max] as const;
}

export function hsvToHex({ hue, saturation, value }: { hue: number; saturation: number; value: number }) {
  const chroma = value * saturation;
  const offset = value - chroma;
  const second = chroma * (1 - Math.abs(((hue / HUE_SECTOR_DEGREES) % 2) - 1));
  const channelsBySector = [
    [chroma, second, 0],
    [second, chroma, 0],
    [0, chroma, second],
    [0, second, chroma],
    [second, 0, chroma],
    [chroma, 0, second]
  ];
  // The modulo is for a full turn, which is where the circle starts
  const channels = channelsBySector[Math.floor(hue / HUE_SECTOR_DEGREES) % HUE_SECTOR_COUNT] ?? [];

  return `#${channels
    .map(channel =>
      Math.round((channel + offset) * CHANNEL_MAX)
        .toString(HEX_RADIX)
        .padStart(2, "0")
    )
    .join("")}`;
}
