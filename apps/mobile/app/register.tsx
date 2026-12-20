import { router } from "expo-router";
import { useState } from "react";
import { Button, Field, Input, Screen, Segmented } from "@/components/ui";
import { useApp, useDo } from "@/lib/app";
type Role = "shopkeeper" | "rider" | "customer"; const ABOUT: Record<Role, string> = { shopkeeper: "You run a shop and want to fill orders with your neighbours.", rider: "You collect from shops and deliver to doors.", customer: "You order from the shops on your lane." };
export default function Register() {
  const { core } = useApp(), [role, setRole] = useState<Role>("shopkeeper"), [name, setName] = useState(""), [email, setEmail] = useState(""), [password, setPassword] = useState(""), [language, setLang] = useState<"en" | "hi" | "kn">("en"), go = useDo(() => core.register({ role, name: name.trim(), email: email.trim(), password, language }), { then: () => router.replace("/") });
  return <Screen title="Create an account" back refresh={false} foot={<Button look="accent" busy={go.isPending} disabled={name.trim().length < 2 || !email.includes("@") || password.length < 10} onPress={() => go.mutate()}>Create account</Button>}>
    <Field label="I am a" hint={ABOUT[role]}><Segmented label="Your part" value={role} onChange={setRole} options={[{ id: "shopkeeper", label: "Shopkeeper" }, { id: "rider", label: "Rider" }, { id: "customer", label: "Customer" }]} /></Field>
    <Field label="Your name"><Input label="Your name" value={name} onChangeText={setName} autoComplete="name" maxLength={80} /></Field><Field label="Email"><Input label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" /></Field><Field label="Password" hint="At least 10 characters" error={go.error && go.error.name !== "OfflineError" ? go.error.message : null}><Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" /></Field>
    <Field label="Language for voice"><Segmented label="Language for voice" value={language} onChange={setLang} options={[{ id: "en", label: "English" }, { id: "hi", label: "हिन्दी" }, { id: "kn", label: "ಕನ್ನಡ" }]} /></Field></Screen>;
}
