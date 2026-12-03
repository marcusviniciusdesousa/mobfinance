import type { AccountType } from '@/types/database';

export interface BankPreset {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
  textColor: string;
  badgeText: string;
  defaultAccountType: AccountType;
  icon: 'landmark' | 'wallet' | 'building';
}

/**
 * Catálogo oficial dos 15 principais bancos do Brasil + Carteira / Dinheiro Físico + Outro Banco.
 */
export const BRAZILIAN_BANKS: BankPreset[] = [
  {
    id: 'nubank',
    name: 'Nubank',
    shortName: 'Nubank',
    primaryColor: '#820AD1',
    textColor: '#FFFFFF',
    badgeText: 'Nu',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'itau',
    name: 'Itaú',
    shortName: 'Itaú',
    primaryColor: '#EC7000',
    textColor: '#FFFFFF',
    badgeText: 'Itaú',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'banco_do_brasil',
    name: 'Banco do Brasil',
    shortName: 'BB',
    primaryColor: '#F8D117',
    textColor: '#003882',
    badgeText: 'BB',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'bradesco',
    name: 'Bradesco',
    shortName: 'Bradesco',
    primaryColor: '#CC092F',
    textColor: '#FFFFFF',
    badgeText: 'Brad',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'santander',
    name: 'Santander',
    shortName: 'Santander',
    primaryColor: '#EC0000',
    textColor: '#FFFFFF',
    badgeText: 'Sant',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'caixa',
    name: 'Caixa Econômica',
    shortName: 'Caixa',
    primaryColor: '#005CA9',
    textColor: '#FFFFFF',
    badgeText: 'CEF',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'inter',
    name: 'Inter',
    shortName: 'Inter',
    primaryColor: '#FF7A00',
    textColor: '#FFFFFF',
    badgeText: 'Inter',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'c6',
    name: 'C6 Bank',
    shortName: 'C6',
    primaryColor: '#242424',
    textColor: '#FFFFFF',
    badgeText: 'C6',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'btg',
    name: 'BTG Pactual',
    shortName: 'BTG',
    primaryColor: '#001E62',
    textColor: '#FFFFFF',
    badgeText: 'BTG',
    defaultAccountType: 'investment',
    icon: 'landmark',
  },
  {
    id: 'picpay',
    name: 'PicPay',
    shortName: 'PicPay',
    primaryColor: '#21C25E',
    textColor: '#FFFFFF',
    badgeText: 'Pic',
    defaultAccountType: 'wallet',
    icon: 'landmark',
  },
  {
    id: 'mercado_pago',
    name: 'Mercado Pago',
    shortName: 'Mercado Pago',
    primaryColor: '#009EE3',
    textColor: '#FFFFFF',
    badgeText: 'MP',
    defaultAccountType: 'wallet',
    icon: 'landmark',
  },
  {
    id: 'pagbank',
    name: 'PagBank',
    shortName: 'PagBank',
    primaryColor: '#00A859',
    textColor: '#FFFFFF',
    badgeText: 'Pag',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'sicredi',
    name: 'Sicredi',
    shortName: 'Sicredi',
    primaryColor: '#3FA110',
    textColor: '#FFFFFF',
    badgeText: 'Sicr',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'sicoob',
    name: 'Sicoob',
    shortName: 'Sicoob',
    primaryColor: '#003641',
    textColor: '#FFFFFF',
    badgeText: 'Sico',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'neon',
    name: 'Neon',
    shortName: 'Neon',
    primaryColor: '#00A4E0',
    textColor: '#FFFFFF',
    badgeText: 'Neon',
    defaultAccountType: 'checking',
    icon: 'landmark',
  },
  {
    id: 'wallet_cash',
    name: 'Carteira / Dinheiro Físico',
    shortName: 'Carteira',
    primaryColor: '#10B981',
    textColor: '#FFFFFF',
    badgeText: 'R$',
    defaultAccountType: 'wallet',
    icon: 'wallet',
  },
  {
    id: 'other_bank',
    name: 'Outro Banco',
    shortName: 'Outro',
    primaryColor: '#5E35B1',
    textColor: '#FFFFFF',
    badgeText: 'BCO',
    defaultAccountType: 'checking',
    icon: 'building',
  },
];

export function getBankPreset(bankPresetId: string | null | undefined): BankPreset {
  const found = BRAZILIAN_BANKS.find((bank) => bank.id === bankPresetId);
  return found ?? BRAZILIAN_BANKS[BRAZILIAN_BANKS.length - 1];
}
