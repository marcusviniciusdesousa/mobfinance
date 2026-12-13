import React, { useRef, useState } from 'react';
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
import { Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Eye, EyeOff, KeyRound, Lock, Mail, Wallet } from 'lucide-react-native';
import { useAuth } from '@/services/auth/AuthProvider';
import { useAppTheme } from '@/theme/ThemeProvider';
import { translateAuthError } from '@/utils/authErrors';

export default function LoginScreen() {
  const { signIn, resetPassword } = useAuth();
  const { colors } = useAppTheme();

  const passwordInputRef = useRef<TextInput>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isResetMode, setIsResetMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleLogin() {
    if (submitting) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!email.trim() || !password) {
      setErrorMessage('Informe seu e-mail e sua senha.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (error) {
      setErrorMessage(translateAuthError(error as Error));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword() {
    if (submitting) return;
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!email.trim()) {
      setErrorMessage('Informe o e-mail da sua conta para receber o link de recuperação.');
      return;
    }

    setSubmitting(true);
    try {
      await resetPassword(email);
      setSuccessMessage('Enviamos um e-mail com instruções para redefinir sua senha.');
    } catch (error) {
      setErrorMessage(translateAuthError(error as Error));
    } finally {
      setSubmitting(false);
    }
  }

  function handleEmailSubmit() {
    if (isResetMode) {
      void handleResetPassword();
    } else {
      passwordInputRef.current?.focus();
    }
  }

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
          {/* Cabeçalho da Marca */}
          <Animated.View entering={FadeInDown.duration(500)} className="mb-8 items-center">
            <View className="mb-4 h-16 w-16 items-center justify-center rounded-2xl bg-primary shadow-md">
              <Wallet size={32} color="#FFFFFF" />
            </View>
            <Text className="text-3xl font-bold text-slate-900 dark:text-slate-100">
              MobFinance
            </Text>
            <Text className="mt-1 text-center text-sm text-slate-500 dark:text-slate-400">
              Gestão financeira pessoal na nuvem
            </Text>
          </Animated.View>

          {/* Card de Autenticação */}
          <Animated.View
            entering={FadeInDown.duration(500).delay(120)}
            className="rounded-3xl bg-card-light p-6 shadow-sm dark:bg-card-dark"
          >
            <Text className="mb-1 text-xl font-bold text-slate-900 dark:text-slate-100">
              {isResetMode ? 'Recuperar senha' : 'Entrar na sua conta'}
            </Text>
            <Text className="mb-6 text-sm text-slate-500 dark:text-slate-400">
              {isResetMode
                ? 'Digite seu e-mail cadastrado para receber o link de redefinição.'
                : 'Sua sessão permanece conectada com segurança no dispositivo.'}
            </Text>

            {errorMessage ? (
              <View className="mb-4 rounded-xl border border-expense/30 bg-expense/10 px-4 py-3">
                <Text className="text-sm font-medium text-expense">{errorMessage}</Text>
              </View>
            ) : null}

            {successMessage ? (
              <View className="mb-4 rounded-xl border border-income/30 bg-income/10 px-4 py-3">
                <Text className="text-sm font-medium text-income">{successMessage}</Text>
              </View>
            ) : null}

            {/* Campo E-mail */}
            <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              E-mail
            </Text>
            <View className="mb-4 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark">
              <Mail size={18} color={colors.textMuted} />
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="voce@exemplo.com"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType={isResetMode ? 'send' : 'next'}
                blurOnSubmit={isResetMode}
                onSubmitEditing={handleEmailSubmit}
                className="ml-3 flex-1 text-base text-slate-900 dark:text-slate-100"
              />
            </View>

            {/* Campo Senha */}
            {!isResetMode ? (
              <>
                <Text className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Senha
                </Text>
                <View className="mb-2 flex-row items-center rounded-2xl border border-slate-200 bg-background-light px-4 py-3 dark:border-slate-700 dark:bg-background-dark">
                  <Lock size={18} color={colors.textMuted} />
                  <TextInput
                    ref={passwordInputRef}
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Sua senha"
                    placeholderTextColor={colors.textMuted}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="password"
                    textContentType="password"
                    returnKeyType="go"
                    onSubmitEditing={() => void handleLogin()}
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

                <Pressable
                  onPress={() => {
                    setIsResetMode(true);
                    setErrorMessage(null);
                    setSuccessMessage(null);
                  }}
                  className="mb-6 self-end py-1"
                >
                  <Text className="text-sm font-medium text-primary-light">Esqueci minha senha</Text>
                </Pressable>
              </>
            ) : null}

            {/* Botão Principal */}
            <Pressable
              onPress={isResetMode ? handleResetPassword : handleLogin}
              disabled={submitting}
              className="flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-4 active:opacity-85"
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  {isResetMode ? <KeyRound size={18} color="#FFFFFF" /> : null}
                  <Text className="text-base font-semibold text-white">
                    {isResetMode ? 'Enviar link de recuperação' : 'Entrar'}
                  </Text>
                </>
              )}
            </Pressable>

            {isResetMode ? (
              <Pressable
                onPress={() => {
                  setIsResetMode(false);
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                className="mt-4 items-center py-2"
              >
                <Text className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  Voltar para o login
                </Text>
              </Pressable>
            ) : null}
          </Animated.View>

          {/* Link para Cadastro */}
          <Animated.View
            entering={FadeInDown.duration(500).delay(240)}
            className="mt-6 flex-row items-center justify-center gap-1"
          >
            <Text className="text-sm text-slate-500 dark:text-slate-400">
              Ainda não tem uma conta?
            </Text>
            <Link href="/(auth)/register" asChild>
              <Pressable>
                <Text className="text-sm font-bold text-primary dark:text-primary-light">
                  Criar conta
                </Text>
              </Pressable>
            </Link>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
