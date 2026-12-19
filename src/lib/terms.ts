export const TERMS_VERSION = "2026-12-19-v2";

export const TERMS_TITLE = "Disclaimer, Terms of Use & Limitation of Liability";

export type TermsSection = {
  n: number;
  text: string;
  emphasize?: boolean;
};

export const TERMS_SECTIONS: TermsSection[] = [
  {
    n: 1,
    text: "Demonstration data. This site is a preview and demonstration build. All data, levels, walls, expected moves, charts and calculations, whether live, delayed, third-party or simulated, may be inaccurate, incomplete, delayed or wrong, and must not be relied on as real or accurate for any purpose.",
  },
  {
    n: 2,
    text: "Not advice. Nothing on this site is financial, investment, trading, tax or legal advice, or a recommendation or solicitation to buy or sell any security, option or other instrument. Sigomi is not a registered investment adviser, broker-dealer or financial professional. Trading involves substantial risk of loss and is not suitable for everyone; past results do not guarantee future results. You alone are responsible for your decisions.",
  },
  {
    n: 3,
    text: "Sigomi's limited role. Sigomi designed and developed this site's interface and custom code only. Sigomi does not operate the site and does not provide, own, author, verify or control any market data, simulated data, trading formulas, calculation algorithms or content, or member access, accounts, subscriptions, billing, refunds, Discord or any third-party service. Those belong to and are solely the responsibility of the site operator and their respective owners. Sigomi is not a party to any membership or subscription.",
  },
  {
    n: 4,
    emphasize: true,
    text: 'NO WARRANTIES. THE SITE AND ALL CONTENT ARE PROVIDED "AS IS" AND "AS AVAILABLE," WITH ALL FAULTS AND WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING ACCURACY, COMPLETENESS, TIMELINESS, AVAILABILITY, SECURITY, NON-INFRINGEMENT, MERCHANTABILITY OR FITNESS FOR A PARTICULAR PURPOSE.',
  },
  {
    n: 5,
    emphasize: true,
    text: "LIMITATION OF LIABILITY. TO THE FULLEST EXTENT PERMITTED BY LAW, SIGOMI AND ITS OWNERS, MEMBERS, DEVELOPERS AND CONTRACTORS ARE NOT LIABLE FOR ANY LOSS OR DAMAGE OF ANY KIND, WHETHER DIRECT, INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL OR PUNITIVE, INCLUDING TRADING LOSSES, LOST PROFITS OR LOST DATA, ARISING FROM USE OF OR RELIANCE ON THE SITE, ITS DATA OR CONTENT; THIRD-PARTY DATA, SERVICES OR PLATFORMS; UNAUTHORIZED ACCESS, SECURITY BREACHES OR COMPROMISED CREDENTIALS; OR ANY INTERRUPTION, OUTAGE, DELAY, ERROR, OMISSION OR EVENT BEYOND SIGOMI'S REASONABLE CONTROL. WHERE LIABILITY CANNOT BE EXCLUDED, SIGOMI'S TOTAL LIABILITY IS LIMITED TO DIRECT DAMAGES CAUSED SOLELY BY A DEFECT IN SIGOMI'S OWN CODE, CAPPED AT $100.",
  },
  {
    n: 6,
    text: "Indemnity. You agree to indemnify, defend and hold Sigomi harmless from any claims, losses, damages or costs, including attorneys' fees, arising from your use of the site, your trading decisions, your breach of these terms, or your sharing of site data.",
  },
  {
    n: 7,
    text: "Redistribution. Data, levels and content from this site may not be copied, republished, screenshotted for distribution or shared outside the site without the site operator's permission. Anyone who does so acts at their own risk, is solely responsible for any required data licenses and audience disclaimers, and releases Sigomi from any related claim.",
  },
  {
    n: 8,
    text: "Ownership. Site design, layout, interface and custom source code © 2026 Sigomi. All rights reserved. Market data, simulated data, formulas, algorithms and content belong to their respective owners. Next.js and other open-source components are used under their own licenses.",
  },
  {
    n: 9,
    text: "Accounts. Your login is personal to you. The account holder is responsible for all use of their login, including by anyone they share it with, and anyone using an account is bound by these terms.",
  },
  {
    n: 10,
    text: "Eligibility. You must be 18 or older and comply with the laws that apply to you.",
  },
  {
    n: 11,
    text: "Disputes. These terms are governed by Florida law. Any dispute will be resolved by binding individual arbitration in Florida, not in court, and you waive any right to a jury trial or to participate in a class or representative action. Any claim must be brought within one year after it arises or it is permanently barred.",
  },
  {
    n: 12,
    text: "General. If any part of these terms is found unenforceable, it is limited to the minimum extent necessary and the rest remains in effect. Updated terms take effect when you accept them at your next login. Your acceptance of these terms is recorded each time you agree.",
  },
];
