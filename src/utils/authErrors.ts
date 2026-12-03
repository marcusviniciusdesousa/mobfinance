/**
 * Tradutor de mensagens de erro do Supabase Auth para Português (BR)
 * e validador em tempo real de força de senha.
 */

export interface PasswordStrengthResult {
  criteria: {
    minLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  score: number;
  isStrong: boolean;
  label: 'Muito fraca' | 'Fraca' | 'Razoável' | 'Forte';
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const criteria = {
    minLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };

  const score = Object.values(criteria).filter(Boolean).length;
  const isStrong = score === 5;

  let label: PasswordStrengthResult['label'] = 'Muito fraca';
  if (score === 5) {
    label = 'Forte';
  } else if (score >= 4) {
    label = 'Razoável';
  } else if (score >= 2) {
    label = 'Fraca';
  }

  return { criteria, score, isStrong, label };
}

export function translateAuthError(error: string | Error | null | undefined): string {
  if (!error) {
    return 'Ocorreu um erro inesperado. Tente novamente.';
  }

  const rawMessage = (typeof error === 'string' ? error : error.message).trim();
  const normalized = rawMessage.toLowerCase();

  if (normalized.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos. Verifique seus dados e tente novamente.';
  }

  if (normalized.includes('email not confirmed')) {
    return 'Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada ou spam.';
  }

  if (
    normalized.includes('user already registered') ||
    normalized.includes('already been registered') ||
    normalized.includes('email already exists')
  ) {
    return 'Este e-mail já está cadastrado. Tente fazer login ou recuperar sua senha.';
  }

  if (
    normalized.includes('password should be at least') ||
    normalized.includes('weak_password') ||
    normalized.includes('password is too weak')
  ) {
    return 'A senha é muito fraca. Utilize letras maiúsculas, minúsculas, números e símbolos.';
  }

  if (
    normalized.includes('unable to validate email address') ||
    normalized.includes('invalid email') ||
    normalized.includes('invalid format')
  ) {
    return 'Formato de e-mail inválido. Verifique o endereço digitado.';
  }

  if (
    normalized.includes('rate limit') ||
    normalized.includes('too many requests') ||
    normalized.includes('email rate limit exceeded') ||
    normalized.includes('for security purposes, you can only request this after')
  ) {
    return 'Muitas tentativas em sequência. Aguarde alguns instantes antes de tentar novamente.';
  }

  if (
    normalized.includes('network request failed') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('network error') ||
    normalized.includes('timeout')
  ) {
    return 'Sem conexão com a internet no momento. Verifique seu Wi-Fi ou dados móveis.';
  }

  if (normalized.includes('signup is disabled') || normalized.includes('signups not allowed')) {
    return 'O cadastro de novas contas está temporariamente desabilitado.';
  }

  if (normalized.includes('user not found')) {
    return 'Nenhuma conta foi encontrada com este e-mail.';
  }

  if (normalized.includes('same password') || normalized.includes('different from the old password')) {
    return 'A nova senha precisa ser diferente da senha anterior.';
  }

  if (normalized.includes('invalid refresh token') || normalized.includes('session_not_found')) {
    return 'Sua sessão expirou. Entre novamente na sua conta.';
  }

  return 'Não foi possível concluir a autenticação. Verifique seus dados e tente novamente.';
}
