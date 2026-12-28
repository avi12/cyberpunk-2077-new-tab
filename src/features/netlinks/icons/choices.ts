import iconCoffee from "@/assets/icons/life/coffee.svg?raw";
import iconGem from "@/assets/icons/life/gem.svg?raw";
import iconHamburger from "@/assets/icons/life/hamburger.svg?raw";
import iconHeart from "@/assets/icons/life/heart.svg?raw";
import iconPawPrint from "@/assets/icons/life/paw-print.svg?raw";
import iconShoppingBag from "@/assets/icons/life/shopping-bag.svg?raw";
import iconShoppingBasket from "@/assets/icons/life/shopping-basket.svg?raw";
import iconStar from "@/assets/icons/life/star.svg?raw";
import iconAperture from "@/assets/icons/media/aperture.svg?raw";
import iconCctv from "@/assets/icons/media/cctv.svg?raw";
import iconGamepad2 from "@/assets/icons/media/gamepad2.svg?raw";
import iconMusic from "@/assets/icons/media/music.svg?raw";
import iconNewspaper from "@/assets/icons/media/newspaper.svg?raw";
import iconPalette from "@/assets/icons/media/palette.svg?raw";
import iconPodcast from "@/assets/icons/media/podcast.svg?raw";
import iconPopcorn from "@/assets/icons/media/popcorn.svg?raw";
import iconTvMinimalPlay from "@/assets/icons/media/tv-minimal-play.svg?raw";
import iconFingerprint from "@/assets/icons/places/fingerprint.svg?raw";
import iconGlobe from "@/assets/icons/places/globe.svg?raw";
import iconHouse from "@/assets/icons/places/house.svg?raw";
import iconMail from "@/assets/icons/places/mail.svg?raw";
import iconMapPin from "@/assets/icons/places/map-pin.svg?raw";
import iconMap from "@/assets/icons/places/map.svg?raw";
import iconMessageCircle from "@/assets/icons/places/message-circle.svg?raw";
import iconPhone from "@/assets/icons/places/phone.svg?raw";
import iconBolt from "@/assets/icons/symbols/bolt.svg?raw";
import iconBookmarkPlus from "@/assets/icons/symbols/bookmark-plus.svg?raw";
import iconRocket from "@/assets/icons/symbols/rocket.svg?raw";
import iconSkull from "@/assets/icons/symbols/skull.svg?raw";
import iconSparkles from "@/assets/icons/symbols/sparkles.svg?raw";
import iconZap from "@/assets/icons/symbols/zap.svg?raw";
import iconBot from "@/assets/icons/work/bot.svg?raw";
import iconBrain from "@/assets/icons/work/brain.svg?raw";
import iconBriefcase from "@/assets/icons/work/briefcase.svg?raw";
import iconChartNoAxesCombined from "@/assets/icons/work/chart-no-axes-combined.svg?raw";
import iconCode from "@/assets/icons/work/code.svg?raw";
import iconDollarSign from "@/assets/icons/work/dollar-sign.svg?raw";
import iconShield from "@/assets/icons/work/shield.svg?raw";
import iconTerminal from "@/assets/icons/work/terminal.svg?raw";
import iconWallet from "@/assets/icons/work/wallet.svg?raw";

// `[name, svg]`. Bookmarks store the name, so these strings are a persisted contract: renaming one orphans
// every bookmark that used it
export const ICON_CHOICES = [
  ["Default", iconBookmarkPlus],
  ["Basket", iconShoppingBasket],
  ["Bolt", iconBolt],
  ["Bot", iconBot],
  ["Brain", iconBrain],
  ["Chat", iconMessageCircle],
  ["Camera", iconAperture],
  ["CCTV", iconCctv],
  ["Chart", iconChartNoAxesCombined],
  ["Code", iconCode],
  ["Coffee", iconCoffee],
  ["Design", iconPalette],
  ["Food", iconHamburger],
  ["Gaming", iconGamepad2],
  ["Gem", iconGem],
  ["Heart", iconHeart],
  ["Home", iconHouse],
  ["Launch", iconRocket],
  ["Mail", iconMail],
  ["Map", iconMap],
  ["Money", iconDollarSign],
  ["Music", iconMusic],
  ["News", iconNewspaper],
  ["Paw", iconPawPrint],
  ["Phone", iconPhone],
  ["Pin", iconMapPin],
  ["Podcast", iconPodcast],
  ["Popcorn", iconPopcorn],
  ["Security", iconFingerprint],
  ["Shield", iconShield],
  ["Shopping", iconShoppingBag],
  ["Skull", iconSkull],
  ["Sparkles", iconSparkles],
  ["Star", iconStar],
  ["Terminal", iconTerminal],
  ["Video", iconTvMinimalPlay],
  ["Wallet", iconWallet],
  ["Web", iconGlobe],
  ["Work", iconBriefcase],
  ["Zap", iconZap]
] as const;

export type IconName = (typeof ICON_CHOICES)[number][0];

export const ICON_NAMES = ICON_CHOICES.map(([name]) => name);

const DEFAULT_CHOICE = ICON_CHOICES[0];

export const [DEFAULT_ICON] = DEFAULT_CHOICE;

export function iconByName(name: string) {
  const [, svg] = ICON_CHOICES.find(([choice]) => choice === name) ?? DEFAULT_CHOICE;

  return svg;
}
