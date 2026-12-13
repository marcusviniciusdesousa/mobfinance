import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Link, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Mail,
  User,
} from 'lucide-react-native';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import { evaluatePasswordStrength, translateAuthError } from '@/utils/authErrors';

export default function RegisterScreen() {
  const { signUp } = useAuth();
  const { colors } = useAppTheme();
  const router = useRouter();

  const emailInputRef = useRef<TextInput>(null);
  const passwordInputRef = useRef<TextInput>(null);
  const confirmPasswordInputRef = useRef<TextInput>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [awaitingEmailConfirmation, setAwaitingEmailConfirmation] = useState(false);

  const strength = useMemo(() => evaluatePasswordStrength(password), [password]);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const canSubmit =
    !submitting &&
    !awaitingEmailConfirmation &&
    fullName.trim().length > 0 &&
    email.trim().length > 0 &&
    strength.isStrong &&
    passwordsMatch;

  const strengthBarColor = useMemo(() => {
    if (strength.score >= 5) return colors.income;
    if (strength.score >= 4) return '#F59E0B';
    return colors.expense;
  }, [strength.score, colors.income, colors.expense]);

  async function handleRegister() {
    if (submitting) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!fullName.trim() || !email.trim() || !password) {
      setErrorMessage('Preencha nome completo, e-mail e senha.');
      return;
    }

    if (!strength.isStrong) {
      setErrorMessage('A senha precisa atender a todos os critérios de segurança abaixo.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('As senhas informadas não coincidem.');
      return;
    }

    setSubmitting(true);
    try {
      const { needsEmailConfirmation } = await signUp({ fullName, email, password });
      if (needsEmailConfirmation) {
        // Não mantém a senha em memória/estado após o cadastro pendente de confirmação.
        setPassword('');
        setConfirmPassword('');
        setShowPassword(false);
        setAwaitingEmailConfirmation(true);
        setSuccessMessage(
          'Conta criada! Enviamos um e-mail de confirmação. Confirme-o para entrar.'
        );
      } else {
        setSuccessMessage('Conta criada com sucesso!');
      }
    } catch (error) {
      setErrorMessage(translateAuthError(error as Error));
    } finally {
      setSubmitting(false);
    }
  }

  function handleConfirmSubmit() {
    if (canSubmit) {
      void handleRegister();
    }
  }

  const criteriaItems = [
    { key: 'minLength', label: 'Mínimo de 8 caracteres', met: strength.criteria.minLength },
    { key: 'hasUppercase', label: '1 letra maiúscula (A-Z)', met: strength.criteria.hasUppercase },
    { key: 'hasLowercase', label: '1 letra minúscula (a-z)', met: strength.criteria.hasLowercase },
    { key: 'hasNumber', label: '1 número (0-9)', met: strength.criteria.hasNumber },
    { key: 'hasSpecial', label: '1 caractere especial (!@#$%...)', met: strength.criteria.hasSpecial },
  ];

  return (
    <SafeAreaView className="flex-1 bg-background-light dark:bg-background-dark">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }}
          keyboardShouldPersistTaps="handled"
        >
          <Animated.View entering={FadeInDown.duration(400)} className="self-start">
            <Pressable
              onPress={() => router.back()}
              className="mb-6 flex-row items-center gap-2 self-start py-1"
            >
              <ArrowLeft size={20} color={colors.primary} />
              <Text className="text-sm font-semibold text-primary dark:text-primary-light">
                Voltar
              </Text>
            </Pressable>
          </Animated.View>

          <Animated.View
            entering={FadeInDown.duration(500).delay(100)}
            className="rounded-3xl bg-card-light p-6 shadow-sm dark:bg-card-dark"
          >
            <Text className="mb-1 text-2xl font-bold text-slate-900 dark:text-slate-100">
              Criar conta
            </Text>
            <Text className="mb-6 text-sm text-slate-500 dark:text-slate-400">
              Configure seu acesso único com backup em nuvem no Supabase.
            </Text>

            {errorMessage ? (
              <View className="mb-4 rounded-xl border border-expense/30 bg-expense/10 px-4 py-3">
                <Text className="text-sm font-medium text-expense">{errorMessage}</Text>
              </View>
            ) : null}

            {successMessage ? (
              <View className="mb-4 rounded-xl border border-income/30 bg-income/10 px-4 py-3">
                <Text className="text-sm font-medium text-income">{successMessage}</Text>
                {awaitingEmailConfirmation ? (
                  <Pressable
                    onPress={() => router.replace('/(auth)/login')}
                    accessibilityRole="button"
                    accessibilityLabel="Ir para o login"
                    className="mt-3 flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 active:opacity-85"
                  >
                    <LogIn size={18} color="#FFFFFF" />
                    <Text className="text-sm font-bold text-white">Ir para o login</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Nome Completo */}
            <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Nome completo
            </Text>
            <View className="mb-4 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark">
              <User size={18} color={colors.textMuted} />
              <TextInput
                value={fullName}
                onChangeText={setFullName}
                placeholder="Seu nome"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => emailInputRef.current?.focus()}
                className="ml-3 flex-1 text-base text-slate-900 dark:text-slate-100"
              />
            </View>

            {/* E-mail */}
            <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              E-mail
            </Text>
            <View className="mb-4 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark">
              <Mail size={18} color={colors.textMuted} />
              <TextInput
                ref={emailInputRef}
                value={email}
                onChangeText={setEmail}
                placeholder="voce@exemplo.com"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => passwordInputRef.current?.focus()}
                className="ml-3 flex-1 text-base text-slate-900 dark:text-slate-100"
              />
            </View>

            {/* Senha */}
            <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Senha forte
            </Text>
            <View className="mb-3 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark">
              <Lock size={18} color={colors.textMuted} />
              <TextInput
                ref={passwordInputRef}
                value={password}
                onChangeText={setPassword}
                placeholder="Crie uma senha forte"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="password-new"
                textContentType="newPassword"
                returnKeyType="next"
                blurOnSubmit={false}
                onSubmitEditing={() => confirmPasswordInputRef.current?.focus()}
                className="ml-3 flex-1 text-base text-slate-900 dark:text-slate-100"
              />
              <Pressable onPress={() => setShowPassword((prev) => !prev)} hitSlop={8}>
                {showPassword ? (
                  <EyeOff size={18} color={colors.textMuted} />
                ) : (
                  <Eye size={18} color={colors.textMuted} />
                )}
              </Pressable>
            </View>

            {/* Indicador visual em tempo real da força da senha */}
            <View className="mb-4 rounded-2xl bg-background-light p-3.5 dark:bg-background-dark">
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Força da senha
                </Text>
                <Text className="text-xs font-bold" style={{ color: strengthBarColor }}>
                  {password.length === 0 ? 'Não informada' : strength.label}
                </Text>
              </View>

              <View className="mb-3 flex-row gap-1.5">
                {[1, 2, 3, 4, 5].map((step) => (
                  <View
                    key={step}
                    className="h-1.5 flex-1 rounded-full"
                    style={{
                      backgroundColor:
                        strength.score >= step ? strengthBarColor : colors.border,
                    }}
                  />
                ))}
              </View>

              <View className="gap-1.5">
                {criteriaItems.map((item) => (
                  <View key={item.key} className="flex-row items-center gap-2">
                    {item.met ? (
                      <CheckCircle2 size={14} color={colors.income} />
                    ) : (
                      <Circle size={14} color={colors.textMuted} />
                    )}
                    <Text
                      className={`text-xs ${
                        item.met
                          ? 'font-medium text-income'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Confirmar Senha */}
            <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Confirmar senha
            </Text>
            <View className="mb-2 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark">
              <Lock size={18} color={colors.textMuted} />
              <TextInput
                ref={confirmPasswordInputRef}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Repita a senha"
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="password-new"
                textContentType="newPassword"
                returnKeyType="go"
                onSubmitEditing={handleConfirmSubmit}
                className="ml-3 flex-1 text-base text-slate-900 dark:text-slate-100"
              />
            </View>

            {confirmPassword.length > 0 && !passwordsMatch ? (
              <Text className="mb-4 text-xs font-medium text-expense">
                As senhas informadas não coincidem.
              </Text>
            ) : (
              <View className="mb-4" />
            )}

            <Pressable
              onPress={handleRegister}
              disabled={!canSubmit}
              className={`items-center justify-center rounded-2xl py-4 ${
                canSubmit ? 'bg-primary active:opacity-85' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text
                  className={`text-base font-semibold ${
                    canSubmit ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Cadastrar
                </Text>
              )}
            </Pressable>
          </Animated.View>

          <Animated.View
            entering={FadeInDown.duration(500).delay(220)}
            className="mt-6 flex-row items-center justify-center gap-1"
          >
            <Text className="text-sm text-slate-500 dark:text-slate-400">Já possui conta?</Text>
            <Link href="/(auth)/login" asChild>
              <Pressable>
                <Text className="text-sm font-bold text-primary dark:text-primary-light">
                  Entrar
                </Text>
              </Pressable>
            </Link>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
