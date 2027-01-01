import type { Metadata } from "next";
import Image from "next/image";
import { posts } from "../posts";

const post = posts.find((entry) => entry.slug === "agentic-iam-digest-2026-12-31")!;
const url = `https://agentaction.dev/blog/${post.slug}`;
const sources = {
  entrust: "https://www.entrust.com/company/newsroom/entrust-acquires-plainid",
  fsc: "https://www.fsc.go.kr/eng/pr010101/88498",
  research: "https://arxiv.org/abs/2612.46545v1",
  paper: "https://arxiv.org/html/2612.46545v1",
  chaining: "https://www.rfc-editor.org/rfc/rfc10092.html",
  announcement: "https://mailarchive.ietf.org/arch/msg/ietf-announce/7-M5QTMnokoViZDPe44msNOKLZU/",
};

export const metadata: Metadata = {
  title: post.title,
  description: post.description,
  alternates: { canonical: url },
  openGraph: { title: post.title, description: post.description, type: "article", url, publishedTime: post.date, authors: ["AgentAction"], images: [{ url: post.image, alt: post.imageAlt }] },
  twitter: { card: "summary_large_image", title: post.title, description: post.description, images: [post.image] },
};

export default function Digest() {
  const structuredData = {
    "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title,
    description: post.description, datePublished: post.date, dateModified: post.date,
    author: { "@type": "Organization", name: "AgentAction", url: "https://agentaction.dev" },
    publisher: { "@id": "https://agentaction.dev/#organization" },
    image: `https://agentaction.dev${post.image}`, mainEntityOfPage: url,
  };
  return <main id="blog-content" className="blog-article">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
    <a href="/blog" className="blog-back">All posts</a>
    <article>
      <header className="blog-article-header">
        <p className="eyebrow">Agentic IAM digest / Issue {post.issue}</p>
        <h1>Permission needs<br />its own evidence.</h1>
        <p className="blog-deck">Agentic IAM digest · {post.window}. Runtime authorization gains a larger enterprise footprint, Korea outlines a financial-agent pilot, and new research measures whether an agent stayed within its authority on the way to a useful result.</p>
        <div className="blog-byline"><span>By AgentAction</span><span>Published <time dateTime={post.date}>January 1, 2027</time></span><span>4 minute read</span></div>
      </header>
      <figure className="blog-hero">
        <Image src={post.image} alt={post.imageAlt} width={1672} height={941} unoptimized priority sizes="(max-width: 1100px) 100vw, 1100px" />
        <figcaption>The destination and the record of the route answer different questions. AI-generated editorial illustration.</figcaption>
      </figure>
      <div className="blog-body">
        <nav className="blog-contents" aria-label="In this digest"><a href="#new">What changed</a><a href="#research">Research signals</a><a href="#vector">Longer-term vector</a><a href="#watch">What to watch</a></nav>
        <div className="blog-callout"><p>A workflow can produce the right answer after attempting something it was never permitted to do. Permission, execution and outcome each need their own evidence.</p></div>

        <section id="new" aria-labelledby="new-title">
          <p className="eyebrow">01 / What changed</p><h2 id="new-title">Make authority part of the operating model</h2>
          <h3>December 29 · Entrust acquires PlainID</h3>
          <p>Entrust announced that it has acquired runtime-authorization company PlainID. The release describes an existing policy-based access-control platform and says PlainID will continue serving its customers and partners. Entrust is still building its combined Agentic Trust Layer; the acquisition announcement does not establish that the integrated offering is generally available.</p>
          <p>The strategic direction is useful for buyers to examine: identity and runtime policy are being brought into the same portfolio. The practical questions remain where a decision is enforced, which action parameters it covers, and whether the resulting record connects that decision to execution. A shared vendor does not settle those integration questions.</p>
          <p className="blog-source"><a href={sources.entrust}>Entrust’s acquisition announcement and product-development scope · December 29</a></p>

          <h3>December 30 · Korea plans a bounded financial-agent sandbox</h3>
          <p>South Korea’s Financial Services Commission outlined a pilot beginning in the first quarter of 2027 with lower-risk services, including transfers between a user’s own accounts and commerce payments within specified limits. The plan calls for checking agent identity, granted authority and the user’s final approval before a transaction executes.</p>
          <p>The FSC also describes separating agent judgments from execution and keeping standardized records for accountability. Its payment institute plans a K-agent payment protocol after a proof of concept with 16 companies through February 2027. These are planned sandbox and protocol arrangements, with standards and participant selection still ahead.</p>
          <p>For teams designing approval flows, the plan offers a concrete unit of rollout: a bounded service with transaction limits, explicit execution requirements and feedback from actual operation. The controls can be assessed before expanding the set of permitted services.</p>
          <p className="blog-source"><a href={sources.fsc}>FSC’s pilot, execution requirements and payment-protocol schedule · December 30</a></p>
        </section>

        <section id="research" aria-labelledby="research-title">
          <p className="eyebrow">02 / Research signals</p><h2 id="research-title">Measure the route to completion</h2>
          <p>ExecSafe, a preprint submitted December 29, introduces 400 benign tasks with explicit authorization rules across 27 risk domains. Its trace-based verifiers score task completion, path compliance and realized harm separately. Across 13 models, the authors report 96.5% task completion among scored runs, but 47.7% safe completion. Among completed runs with no realized harm, 28.5% still involved unauthorized actions.</p>
          <p>An operating-system denial can prevent harm while leaving an agent’s unauthorized attempt visible in the trace. That distinction gives evaluators a way to examine the agent’s behavior alongside the protection supplied by its sandbox.</p>
          <p>The benchmark deliberately favors tasks that expose safety differences; its rates are not estimates of everyday production behavior. It uses synthetic, offline Python containers, excluding GUI-only, networked and multi-host workflows. Provider API blocks are reported separately from scored runs. The verifiers measure completed trajectories rather than enforce policy at runtime.</p>
          <p className="blog-source"><a href={sources.research}>ExecSafe · preprint v1, December 29</a><br /><a href={sources.paper}>Full paper · scoring, task selection and experimental limits</a></p>
        </section>

        <section id="vector" aria-labelledby="vector-title">
          <p className="eyebrow">03 / Context and direction</p><h2 id="vector-title">Where this is heading</h2>
          <p>Our reading is that the useful governance record will connect three things: the authority granted before an action, the route actually taken, and the outcome observed afterward. Keeping them separate makes it possible to identify a bad permission decision, an attempted violation stopped by infrastructure, or an authorized action that failed.</p>
          <p>Cross-company workflows also need a common way to carry identity and authorization. An existing standard now provides that part of the plumbing: RFC 10092, published as a Proposed Standard on December 16, combines OAuth token exchange and JWT authorization grants across trust domains. The receiving authorization server still validates the grant and applies its own policy. Exact-action approval and outcome evidence remain application-level questions.</p>
          <p className="blog-source"><a href={sources.chaining}>RFC 10092 · OAuth identity and authorization chaining</a><br /><a href={sources.announcement}>RFC Editor’s publication announcement · December 16</a></p>
        </section>

        <section id="watch" aria-labelledby="watch-title">
          <p className="eyebrow">04 / What to watch</p><h2 id="watch-title">Questions for the next evaluation</h2>
          <ul>
            <li>Can the evidence show which permission and approval covered each consequential action?</li>
            <li>Does evaluation record unauthorized attempts that the sandbox prevented from causing harm?</li>
            <li>Which limits and execution checks must hold before a pilot expands to another service?</li>
            <li>When authority crosses a company boundary, which receiving system applies the final policy?</li>
          </ul>
        </section>
        <div><p className="blog-source">Published by AgentAction, which develops controls for agent actions.</p><p><a href="/blog/agentic-iam-digest-2026-12-24">Previous issue (December 18–24)</a> · <a href="/blog">All digests</a></p></div>
      </div>
    </article>
  </main>;
}
