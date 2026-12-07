import { Contracts } from "@/components/contracts";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { LatestLoans, Mine } from "@/components/home-boxes";
import { Lookup } from "@/components/lookup";

export default function Home() {
  return (
    <div id="top">
      <Header />
      <main className="mx-auto max-w-[1240px] space-y-4 px-4 pb-16 sm:px-6">
        <div className="py-8 sm:py-12">
          <span className="label !text-sea">Loans on Elysium mainnet</span>
          <h1 className="mt-3 max-w-[900px] text-[32px] font-semibold leading-[1.08] tracking-tight sm:text-[48px]">
            Borrow HYPE against Montra coins. <span className="text-gold">Or lend it, with the coins as your security.</span>
          </h1>
          <p className="mt-4 max-w-[720px] text-[15px] leading-relaxed text-soft">
            Lock coins and ask for a loan, or lock HYPE and offer one. The terms are fixed when it starts: what&apos;s lent, what&apos;s repaid, and by when. Repay in
            time and the coins come back; if not, the lender keeps them. No price feed, no margin calls, no liquidations before the due time.
          </p>
        </div>
        <Lookup />
        <LatestLoans index="02" />
        <Mine index="03" />
        <Contracts />
      </main>
      <Footer />
    </div>
  );
}
