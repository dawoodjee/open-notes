import React, { useCallback, useEffect, useState } from 'react';
import { IconButton } from '@/components/IconButton';
import { Text as RNText, Linking, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OtpInput } from 'react-native-otp-entry';
import { useRouter } from 'expo-router';

import { VStack } from '@/components/ui/vstack';
import { HStack } from '@/components/ui/hstack';
import { Input, InputField } from '@/components/ui/input';
import { SettingsHeader } from '@/components/ui/settings-group';
import { MailCheck, UserRound, X } from 'lucide-react-native';
import { AuthButton } from '@/components/auth/AuthButton';
import { GoogleMark } from '@/components/auth/GoogleMark';
import { friendlyAuthError } from '@/lib/auth/authErrors';
import { EMAIL_CODE_ENABLED } from '@/lib/auth/emailCode';

import { supabase } from '@/lib/supabase/client';
import { isValidEmail, normalizeEmail } from '@/lib/validation/email';
import { REDIRECT_TO, signInWithGoogle } from '@/lib/auth/oauth';
import { onEmailLinkError } from '@/lib/auth/emailLinkSignIn';
import { SIGNUPS_CLOSED_NOTICE, fetchSignupsClosed } from '@/lib/auth/signups';
import { useAuth } from '@/contexts/AuthContext';
import { BACKGROUND, useTheme } from '@/contexts/ThemeContext';

type Step = 'email' | 'sent';

// react-native-otp-entry styles through plain style objects rather than
// className, so the theme tokens cannot reach it and these have to be resolved
// here. Same reason ThemeContext.BACKGROUND exists.
const OTP_BORDER = { light: '#e5e5e5', dark: '#2e2e2e' } as const;
const OTP_TEXT = { light: '#0a0a0a', dark: '#fafafa' } as const;
// The lime the rest of the sign-in flow already uses for its primary action.
const OTP_FOCUS = '#84CC16';

/**
 * Seconds before "Resend" is offered again. Supabase refuses a second email to
 * the same address within about a minute on live (and rate-limits the whole
 * project), so a resend tapped too early used to fail with a developer
 * message; and on dev, where it succeeds, the screen gave no sign it had.
 */
const RESEND_COOLDOWN_S = 30;

/** iOS opens the Mail app from this; elsewhere there is no dependable equivalent. */
const CAN_OPEN_MAIL = Platform.OS === 'ios';

// Reached only by tapping "Sign in" in the avatar menu -- never shown
// automatically on launch. Email (send, then open the emailed link -- or type
// its code) plus Google. The LINK is the default (Decisions Log, 2026-12-08):
// live sends Supabase's stock email, which has no code at all, so the screen
// leads with the link and keeps the code as a fallback for emails that carry
// one (dev, self-hosting). Apple omitted for now -- no real credentials yet
// (Stage 4 left it disabled), and a dead button would be untested UI debt.
//
// This screen signs you in and nothing else. It used to grow a third step
// asking a new account to pick a username, which meant profile setup lived in
// two places at once: here for the first time, and Manage Account forever
// after. Two implementations of the same thing drift, and it put an errand
// between the user and the app they were trying to reach. Manage Account now
// owns profile details outright -- it seeds a new account's name and a free
// username from the sign-in provider, so the step wasn't buying much anyway.
export default function EnableSyncScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { scheme } = useTheme();

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resent, setResent] = useState(false);
  // Asked of the server, not configured in the app -- see lib/auth/signups.ts.
  // null (could not ask) shows nothing; a refusal is still explained below.
  const [signupsClosed, setSignupsClosed] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    void fetchSignupsClosed().then((closed) => {
      if (live) setSignupsClosed(closed);
    });
    return () => {
      live = false;
    };
  }, []);

  /**
   * router.back() alone is not enough, and that is the second half of why this
   * screen used to stay open. Back is a no-op when this modal is the only
   * entry in the history stack -- which is exactly the case when the app was
   * launched straight into it, or after a Google round trip through the
   * browser rebuilt the stack.
   */
  const dismiss = useCallback(() => {
    if (router.canDismiss()) router.dismiss();
    else router.replace('/');
  }, [router]);

  /**
   * Close when a session EXISTS, not when a particular call reports one.
   *
   * Dismissal used to be three separate router.back() calls, each conditional
   * on its own code path returning a session. Any route to being signed in
   * that those three didn't cover left the sheet sitting on screen over an app
   * that was, in fact, already signed in. Watching the session covers every
   * route by construction, including ones added later: AuthContext's
   * onAuthStateChange is the single funnel all of them pass through.
   */
  useEffect(() => {
    if (session) dismiss();
  }, [session, dismiss]);

  // A spent or stale link opened while this screen is up says so here, as
  // well as in the Issues log.
  useEffect(() => onEmailLinkError(setError), []);

  // Counts the resend cooldown down one second at a time.
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  // Validity is enforced by the button being unavailable, not by telling
  // someone their half-typed address is wrong. An address is invalid for most
  // of the time it is being typed, so anything that reacts while typing is
  // wrong more often than it is right.
  const emailIsValid = isValidEmail(email);

  async function handleSendCode() {
    // The NORMALISED address is what gets sent and what the code screen
    // echoes, so the account signed into is the one the user will see. A
    // pasted " Jane@Example.com " would otherwise create a different account
    // from the one they already have.
    const address = normalizeEmail(email);
    if (!isValidEmail(address)) return;

    setIsSubmitting(true);
    setError(null);
    // The link comes back to wherever it was asked for: the app's scheme on a
    // phone, this site's origin on web (REDIRECT_TO is per platform -- see
    // lib/auth/webRedirect.ts). Without it, GoTrue falls back to its Site URL,
    // which is the phone scheme, and a browser never receives the session.
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { emailRedirectTo: REDIRECT_TO },
    });
    setIsSubmitting(false);
    if (error) {
      // Plain sentences rather than GoTrue's ("Signups not allowed for this
      // instance", "you can only request this after 47 seconds").
      setError(friendlyAuthError(error));
      return;
    }
    setResent(step === 'sent');
    setEmail(address);
    setCode('');
    setShowCode(false);
    setCooldown(RESEND_COOLDOWN_S);
    setStep('sent');
  }

  // Takes the code as an argument rather than reading state, because
  // auto-submit fires from onFilled with the value that just completed the
  // field -- reading `code` there would see the previous render's value and
  // verify five digits.
  async function handleVerifyCode(submitted: string = code) {
    if (submitted.length !== 6 || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token: submitted,
      type: 'email',
    });
    setIsSubmitting(false);
    if (error) {
      setError(friendlyAuthError(error));
      return;
    }
    // Nothing to do with the session here, and no dismissal either -- the
    // effect above owns that. What this DOES handle is the case that used to
    // fall through silently: no error and no session, where the screen simply
    // sat there looking like the button hadn't been pressed.
    if (!data.session) {
      setError('That code was accepted but no session came back. Try again.');
    }
  }

  async function handleGoogleSignIn() {
    setIsSubmitting(true);
    setError(null);
    try {
      // Dismissal is the session effect's job, not this call's. The other two
      // outcomes ('cancel', 'dismiss') mean the user backed out of the browser
      // themselves, which is not an error and deserves no message.
      await signInWithGoogle();
    } catch (err: any) {
      setError(err?.message ? friendlyAuthError(err) : "Couldn't sign in with Google. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: BACKGROUND[scheme] }}>
      {/* px-6 pt-6 mirrors the p-6 that gluestack's ModalContent applies to
          Settings and Manage Account. This screen is a ROUTE, not a modal, so
          it never got that inset for free -- which is the whole reason its
          content sat 24pt further left than the two sheets it sits beside,
          even though all three ask for px-5 internally. The real inset on a
          sheet is 24 + 20 = 44, so this screen has to say the 24 out loud.

          Kept as a wrapper rather than folded into one px-11 so the number
          keeps its meaning: 24 is "what the modal chrome would have added",
          20 is "the settings inset", and if gluestack's padding ever changes
          it is obvious which half to follow. */}
      <View className="flex-1 px-6 pt-6">
        {/* SettingsHeader rather than a hand-rolled row, so this sheet's title
            sits at the same left edge and weight as Settings and Manage
            Account. The header was the last thing on this screen still
            drawing its own chrome. */}
        <SettingsHeader
          title="Sign in"
          icon={UserRound}
          right={<IconButton icon={X} label="Close" onPress={dismiss} />}
        />

        {/* px-5 pt-4, the same inset Settings' scroll area uses, so the title
            and the field below it start at one left edge. */}
        {/* Scrolls so the keyboard never hides what's below the field: the
            code boxes push Verify and any "That code didn't work" error under
            a number pad on a phone. automaticallyAdjustKeyboardInsets is the
            iOS-native answer (the scroll view insets itself by the keyboard's
            height); "handled" keeps a tap on a button from being spent just
            dismissing the keyboard. */}
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
        >
          <VStack className="px-5 pt-4 pb-6 gap-4">
            {step === 'email' && (
              <>
                <VStack className="gap-1.5 mb-1">
                  <RNText className="text-[22px] font-bold text-foreground">Sync your notes</RNText>
                  <RNText className="text-[15px] leading-[21px] text-muted-foreground">
                    Keep your notes on all your devices. They&apos;re end-to-end encrypted, so only your
                    devices can read them.
                  </RNText>
                </VStack>
                {signupsClosed === true && (
                  <RNText className="text-[15px] text-muted-foreground">{SIGNUPS_CLOSED_NOTICE}</RNText>
                )}

                <VStack className="gap-1.5">
                  <RNText className="text-[13px] font-medium text-muted-foreground">Email</RNText>
                  <Input className="rounded-xl h-12 px-3">
                    <InputField
                      value={email}
                      onChangeText={(text) => {
                        setEmail(text);
                        if (error) setError(null);
                      }}
                      placeholder="you@example.com"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="email"
                      textContentType="emailAddress"
                      keyboardType="email-address"
                      // Return sends, so a keyboard user never has to reach for the button.
                      returnKeyType="send"
                      onSubmitEditing={() => {
                        if (emailIsValid && !isSubmitting) void handleSendCode();
                      }}
                      accessibilityLabel="Email address"
                      className="text-[17px]"
                    />
                  </Input>
                </VStack>

                <AuthButton
                  label="Email me a sign-in link"
                  onPress={() => void handleSendCode()}
                  disabled={!emailIsValid}
                  busy={isSubmitting}
                />

                <HStack className="items-center gap-3 my-1">
                  <VStack className="flex-1 h-px bg-border" />
                  <RNText className="text-[13px] text-muted-foreground">or</RNText>
                  <VStack className="flex-1 h-px bg-border" />
                </HStack>

                <AuthButton
                  variant="secondary"
                  label="Continue with Google"
                  icon={<GoogleMark />}
                  onPress={() => void handleGoogleSignIn()}
                  disabled={isSubmitting}
                />
              </>
            )}

            {step === 'sent' && (
              <>
                <VStack className="items-center gap-3 mt-2 mb-2">
                  <View className="w-16 h-16 rounded-full bg-lime-100 items-center justify-center">
                    <MailCheck size={30} color="#4d7c0f" />
                  </View>
                  <RNText className="text-[22px] font-bold text-foreground text-center">Check your email</RNText>
                  <RNText className="text-[15px] leading-[21px] text-muted-foreground text-center">
                    We sent a sign-in link to{'\n'}
                    <RNText className="font-semibold text-foreground">{email}</RNText>
                    {'\n'}Open it on this device to sign in.
                  </RNText>
                  {resent && (
                    <RNText className="text-[13px] text-lime-700" accessibilityLiveRegion="polite">
                      Sent again. Use the newest email.
                    </RNText>
                  )}
                </VStack>

                {CAN_OPEN_MAIL && (
                  <AuthButton
                    label="Open Mail"
                    onPress={() => void Linking.openURL('message://').catch(() => {})}
                  />
                )}
                <AuthButton
                  variant={CAN_OPEN_MAIL ? 'secondary' : 'primary'}
                  label={cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend email'}
                  onPress={() => void handleSendCode()}
                  disabled={cooldown > 0}
                  busy={isSubmitting && !showCode}
                />

                {EMAIL_CODE_ENABLED &&
                  (!showCode ? (
                    <AuthButton variant="quiet" label="Enter a code instead" onPress={() => setShowCode(true)} />
                  ) : (
                    <VStack className="gap-3 mt-1">
                      <RNText className="text-[15px] text-muted-foreground">
                        Or type the 6-digit code from the email.
                      </RNText>
                      {/* One box per digit. Beyond looking right, this fixes a real
                          bug: the old single field gated its button on the RAW
                          string length, so a code pasted as "123 456" was seven
                          characters and the button stayed dead. */}
                      <OtpInput
                        numberOfDigits={6}
                        autoFocus
                        focusColor={OTP_FOCUS}
                        // What makes iOS offer the code straight from the
                        // notification banner and Android autofill it.
                        textInputProps={{
                          autoComplete: 'one-time-code',
                          textContentType: 'oneTimeCode',
                          accessibilityLabel: 'Six-digit sign-in code',
                        }}
                        onTextChange={(text) => {
                          setCode(text);
                          if (error) setError(null);
                        }}
                        // Fires on the sixth digit, so the common case needs no
                        // Verify tap. The button stays for the retry after a wrong
                        // code, when the field is already full.
                        onFilled={(filled) => void handleVerifyCode(filled)}
                        theme={{
                          pinCodeContainerStyle: {
                            borderColor: OTP_BORDER[scheme],
                            backgroundColor: 'transparent',
                            borderWidth: 1,
                            borderRadius: 12,
                            width: 46,
                            height: 52,
                          },
                          pinCodeTextStyle: { color: OTP_TEXT[scheme], fontSize: 20, fontWeight: '600' },
                          focusStickStyle: { backgroundColor: OTP_FOCUS },
                        }}
                      />
                      <AuthButton
                        label="Verify"
                        onPress={() => void handleVerifyCode()}
                        disabled={code.length !== 6}
                        busy={isSubmitting}
                      />
                    </VStack>
                  ))}

                <AuthButton
                  variant="quiet"
                  label="Use a different email"
                  onPress={() => {
                    setError(null);
                    setResent(false);
                    setStep('email');
                  }}
                />
              </>
            )}

            {error && (
              <RNText className="text-[15px] text-destructive text-center" accessibilityLiveRegion="assertive">
                {error}
              </RNText>
            )}
          </VStack>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
