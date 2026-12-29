import React, { useState } from "react";
import { Text, View } from "react-native";
import { Banner, BrandMark, Btn, Kicker, Screen } from "@/components/ui";
import { colors } from "@/lib/theme";

// Fictional catalogue, deliberately independent of live cafe slugs, cart and APIs.
const menu = [
  { id: "sample-coffee", name: "Cappuccino", price: 150 },
  { id: "sample-tea", name: "Masala chai", price: 80 },
  { id: "sample-sandwich", name: "Grilled veggie sandwich", price: 180 },
];
const money = (n: number) => "₹" + n.toFixed(2);
export default function PublicDemo() {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reviewed, setReviewed] = useState(false);
  const subtotal = menu.reduce((sum, item) => sum + item.price * (qty[item.id] || 0), 0);
  const tax = Math.round(subtotal * 5) / 100;
  const change = (id: string, by: number) => {
    setReviewed(false);
    setQty((prev) => ({ ...prev, [id]: Math.min(20, Math.max(0, (prev[id] || 0) + by)) }));
  };
  return (
    <Screen maxWidth={640}>
      <BrandMark />
      <Kicker>Fictional café · table 04</Kicker>
      <Text accessibilityRole="header" style={{fontSize: 30, fontWeight: "800", color: colors.ink, marginVertical: 12}}>Try a sample order</Text>
      <Banner kind="info">This is a local simulation. No kitchen, real bill, payment, account, or customer details are involved.</Banner>
      <View style={{gap: 12, marginVertical: 20}}>
        {menu.map((item) => (
          <View key={item.id} style={{borderWidth: 1, borderColor: colors.ink, borderRadius: 12, padding: 16, gap: 10, backgroundColor: colors.white}}>
            <Text style={{fontSize: 19, fontWeight: "700", color: colors.ink}}>{item.name}</Text>
            <Text style={{color: colors.ink}}>{money(item.price)}</Text>
            <View style={{flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10}}>
              <Btn label={"Remove " + item.name} variant="outline" disabled={!qty[item.id]} onPress={() => change(item.id, -1)} />
              <Text accessibilityLiveRegion="polite" style={{fontWeight:"700"}}>{qty[item.id] || 0}</Text>
              <Btn label={"Add " + item.name} disabled={(qty[item.id] || 0) >= 20} onPress={() => change(item.id, 1)} />
            </View>
          </View>
        ))}
      </View>
      <View style={{gap: 8, borderWidth: 1, borderColor: colors.ink, borderRadius: 12, padding: 16, backgroundColor: colors.white}}>
        <Text>Subtotal: {money(subtotal)}</Text>
        <Text>Illustrative tax (5%): {money(tax)}</Text>
        <Text style={{fontSize: 22, fontWeight:"800"}}>Sample total: {money(subtotal + tax)}</Text>
        <Btn label="Simulate order review" disabled={!subtotal} onPress={() => setReviewed(true)} />
        {reviewed ? <Text accessibilityLiveRegion="polite" style={{color: colors.ink}}>Sample order reviewed. Nothing has been sent to a kitchen.</Text> : null}
        <Btn label="Reset sample" variant="outline" onPress={() => { setQty({}); setReviewed(false); }} />
        <Btn label="Back to Cafes" variant="ghost" href="/" />
      </View>
    </Screen>
  );
}
