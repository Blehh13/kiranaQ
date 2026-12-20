import { router } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import { Button, Field, Input, Screen } from "@/components/ui";
import { API, useApp, useDo } from "@/lib/app";
export default function Login() {
  const { core } = useApp(), [email, setEmail] = useState(""), [password, setPassword] = useState(""), go = useDo(() => core.signIn(email.trim(), password), { then: () => router.replace("/") });
  return <Screen title="Sign in" back refresh={false} foot={<><Button look="accent" busy={go.isPending} disabled={!email.includes("@") || !password} onPress={() => go.mutate()}>Sign in</Button><Button look="ghost" small onPress={() => void Linking.openURL(`${API}/forgot`)}>I forgot my password</Button></>}>
    <Field label="Email"><Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="username" /></Field><Field label="Password" error={go.error && go.error.name !== "OfflineError" ? go.error.message : null}><Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" onSubmitEditing={() => go.mutate()} /></Field></Screen>;
}
