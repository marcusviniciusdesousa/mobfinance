import {
  Anchor,
  Apple,
  Baby,
  BadgePercent,
  Banknote,
  Bath,
  Bed,
  Beer,
  Bike,
  Bitcoin,
  Bolt,
  Bone,
  Book,
  BookOpen,
  Briefcase,
  Brush,
  Building2,
  Bus,
  Calculator,
  Camera,
  Car,
  CarFront,
  Cat,
  CircleDollarSign,
  Clapperboard,
  Clock,
  Cloud,
  Coffee,
  Coins,
  Cookie,
  CreditCard,
  Crown,
  DollarSign,
  Dog,
  Droplets,
  Dumbbell,
  Factory,
  FileText,
  Film,
  Fish,
  Flame,
  Flower2,
  Footprints,
  Fuel,
  Gamepad2,
  Gauge,
  Gem,
  Gift,
  Glasses,
  Globe,
  GraduationCap,
  HandCoins,
  HandHeart,
  Handshake,
  Hammer,
  Headphones,
  Heart,
  HeartPulse,
  Home,
  Hotel,
  IceCream,
  Key,
  Landmark,
  Laptop,
  Leaf,
  Library,
  Lightbulb,
  Luggage,
  Mail,
  MapPin,
  Martini,
  Medal,
  Monitor,
  Mountain,
  Music,
  Newspaper,
  Package,
  Paintbrush,
  Palette,
  PartyPopper,
  PawPrint,
  Percent,
  Phone,
  PiggyBank,
  Pill,
  Pizza,
  Plane,
  Plug,
  Popcorn,
  Printer,
  Receipt,
  Rocket,
  Sandwich,
  Scale,
  School,
  Scissors,
  Shield,
  ShieldCheck,
  Ship,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Smile,
  Sofa,
  Soup,
  Sparkles,
  Sprout,
  Stethoscope,
  Store,
  Sun,
  Syringe,
  Tag,
  Tent,
  Ticket,
  Train,
  TreePine,
  TrendingUp,
  Trophy,
  Truck,
  Tv,
  Umbrella,
  Users,
  Utensils,
  Video,
  Wallet,
  Watch,
  Wifi,
  Wine,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';

/**
 * Mapa de ícones disponíveis para categorias, contas, cartões e objetivos.
 * Os nomes originais foram preservados para manter compatibilidade com dados já salvos.
 */
export const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  // --- Ícones originais (compatibilidade) ---
  BookOpen,
  Briefcase,
  Bus,
  Car,
  Coffee,
  Coins,
  CreditCard,
  DollarSign,
  Dumbbell,
  Film,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Music,
  PawPrint,
  PiggyBank,
  Pill,
  Plane,
  Receipt,
  Shield,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Stethoscope,
  Tag,
  TrendingUp,
  Utensils,
  Wallet,
  Wifi,
  Wrench,
  Zap,

  // --- Moradia e casa ---
  Bed,
  Sofa,
  Bath,
  Hammer,
  Key,
  Building2,
  Hotel,

  // --- Contas e utilidades ---
  Bolt,
  Lightbulb,
  Droplets,
  Flame,
  Plug,
  Phone,
  Mail,
  Printer,
  FileText,

  // --- Mercado, alimentação e delivery ---
  ShoppingBasket,
  Apple,
  Pizza,
  Sandwich,
  Soup,
  Cookie,
  IceCream,
  Beer,
  Wine,
  Martini,
  Package,
  Store,

  // --- Transporte, combustível e manutenção ---
  CarFront,
  Bike,
  Train,
  Truck,
  Gauge,
  Footprints,
  Anchor,
  Ship,
  MapPin,

  // --- Saúde, farmácia e bem-estar ---
  Syringe,
  Heart,
  HandHeart,
  Smile,
  Baby,

  // --- Pets ---
  Dog,
  Cat,
  Bone,
  Fish,

  // --- Educação, cursos e trabalho ---
  Book,
  School,
  Library,
  Laptop,
  Monitor,
  Users,
  Handshake,
  Factory,
  Calculator,

  // --- Assinaturas, streaming e lazer ---
  Tv,
  Video,
  Clapperboard,
  Popcorn,
  Headphones,
  Camera,
  Ticket,
  PartyPopper,
  Trophy,
  Medal,

  // --- Viagens e natureza ---
  Luggage,
  Globe,
  Tent,
  Mountain,
  TreePine,
  Sun,
  Umbrella,
  Cloud,
  Leaf,
  Sprout,
  Flower2,

  // --- Vestuário e beleza ---
  Glasses,
  Watch,
  Scissors,
  Brush,
  Paintbrush,
  Palette,
  Gem,
  Crown,

  // --- Presentes, impostos e finanças ---
  Banknote,
  CircleDollarSign,
  HandCoins,
  Percent,
  BadgePercent,
  Scale,
  ShieldCheck,
  Bitcoin,
  Rocket,
  Newspaper,
  Clock,
};

/** Nomes de todos os ícones disponíveis (útil para seletores de ícone). */
export const CATEGORY_ICON_NAMES: string[] = Object.keys(CATEGORY_ICON_MAP);

export function getCategoryIcon(iconName: string): LucideIcon {
  return CATEGORY_ICON_MAP[iconName] ?? Tag;
}

/**
 * Paleta com 24 cores harmoniosas (tons suaves e médios) que mantêm bom contraste
 * tanto sobre fundos claros quanto escuros. Distribuídas ao redor do círculo cromático,
 * seguidas de neutros. Use para categorias, contas e cartões.
 */
export const ENTITY_COLOR_PALETTE: string[] = [
  '#EF6B6B', // vermelho coral
  '#F2845C', // laranja queimado
  '#F4A259', // laranja suave
  '#F2C14E', // âmbar
  '#D4C34F', // mostarda
  '#A5C95A', // lima
  '#6CBF6B', // verde folha
  '#3FB58A', // verde esmeralda
  '#2FB5A3', // verde-água
  '#35B2C4', // turquesa
  '#3FA7DB', // azul céu
  '#4B8DE0', // azul médio
  '#5E7CE2', // azul royal
  '#7A6FE0', // índigo
  '#9363D9', // violeta
  '#B35FCF', // orquídea
  '#CF5DB8', // magenta suave
  '#E1618F', // rosa
  '#E87A8D', // rosé
  '#C98B6B', // terracota
  '#A78B6E', // caramelo
  '#8C9A6B', // oliva
  '#7C8AA0', // azul acinzentado
  '#8A8F98', // grafite claro
];
