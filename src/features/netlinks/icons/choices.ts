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

interface IconChoice {
  name: string;
  svg: string;
}

// Bookmarks store the `name`, so these strings are a persisted contract: renaming one orphans
// every bookmark that used it
export const ICON_CHOICES = [
  {
    name: "Default",
    svg: iconBookmarkPlus
  },
  {
    name: "Basket",
    svg: iconShoppingBasket
  },
  {
    name: "Bolt",
    svg: iconBolt
  },
  {
    name: "Bot",
    svg: iconBot
  },
  {
    name: "Brain",
    svg: iconBrain
  },
  {
    name: "Chat",
    svg: iconMessageCircle
  },
  {
    name: "Camera",
    svg: iconAperture
  },
  {
    name: "CCTV",
    svg: iconCctv
  },
  {
    name: "Chart",
    svg: iconChartNoAxesCombined
  },
  {
    name: "Code",
    svg: iconCode
  },
  {
    name: "Coffee",
    svg: iconCoffee
  },
  {
    name: "Design",
    svg: iconPalette
  },
  {
    name: "Food",
    svg: iconHamburger
  },
  {
    name: "Gaming",
    svg: iconGamepad2
  },
  {
    name: "Gem",
    svg: iconGem
  },
  {
    name: "Heart",
    svg: iconHeart
  },
  {
    name: "Home",
    svg: iconHouse
  },
  {
    name: "Launch",
    svg: iconRocket
  },
  {
    name: "Mail",
    svg: iconMail
  },
  {
    name: "Map",
    svg: iconMap
  },
  {
    name: "Money",
    svg: iconDollarSign
  },
  {
    name: "Music",
    svg: iconMusic
  },
  {
    name: "News",
    svg: iconNewspaper
  },
  {
    name: "Paw",
    svg: iconPawPrint
  },
  {
    name: "Phone",
    svg: iconPhone
  },
  {
    name: "Pin",
    svg: iconMapPin
  },
  {
    name: "Podcast",
    svg: iconPodcast
  },
  {
    name: "Popcorn",
    svg: iconPopcorn
  },
  {
    name: "Security",
    svg: iconFingerprint
  },
  {
    name: "Shield",
    svg: iconShield
  },
  {
    name: "Shopping",
    svg: iconShoppingBag
  },
  {
    name: "Skull",
    svg: iconSkull
  },
  {
    name: "Sparkles",
    svg: iconSparkles
  },
  {
    name: "Star",
    svg: iconStar
  },
  {
    name: "Terminal",
    svg: iconTerminal
  },
  {
    name: "Video",
    svg: iconTvMinimalPlay
  },
  {
    name: "Wallet",
    svg: iconWallet
  },
  {
    name: "Web",
    svg: iconGlobe
  },
  {
    name: "Work",
    svg: iconBriefcase
  },
  {
    name: "Zap",
    svg: iconZap
  }
] as const satisfies readonly IconChoice[];

export type IconName = (typeof ICON_CHOICES)[number]["name"];

export const ICON_NAMES = ICON_CHOICES.map(choice => choice.name);

const DEFAULT_CHOICE = ICON_CHOICES[0];

export const DEFAULT_ICON = DEFAULT_CHOICE.name;

export function iconByName(name: string) {
  return (ICON_CHOICES.find(entry => entry.name === name) ?? DEFAULT_CHOICE).svg;
}
