import type { Metadata } from "next";
import Image from "next/image";
import { posts } from "../posts";

const post = posts.find((entry) => entry.slug === "agentic-iam-digest-2026-12-03")!;
const url = `https://agentaction.dev/blog/${post.slug}`;
const sources = {
  salesforce: "https://www.salesforce.com/news/stories/agent-identity-business-context/",
  crowdstrike: "https://crowdstrike.gcs-web.com/news-releases/news-release-details/crowdstrike-brings-ai-kill-switch-openshell-nvidia",
  akamai: "https://www.ir.akamai.com/news-releases/news-release-details/akamai-helps-safeguard-enterprise-ai-agents-new-agent-security",
  research: "https://arxiv.org/abs/2611.39420v1",
  paper: "https://arxiv.org/html/2611.39420v1",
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
        <h1>Who sets<br />the agent’s limits?</h1>
        <p className="blog-deck">Agentic IAM digest · {post.window}. New announcements address agent identities, runtime intervention, and policy across platforms. Research points to a basic requirement underneath them: someone has to state the permitted scope.</p>
        <div className="blog-byline"><span>By AgentAction</span><span>Published <time dateTime={post.date}>December 4, 2026</time></span><span>3 minute read</span></div>
      </header>
      <figure className="blog-hero">
        <Image src={post.image} alt={post.imageAlt} width={1672} height={941} unoptimized priority sizes="(max-width: 1100px) 100vw, 1100px" />
        <figcaption>A permitted path has a boundary defined outside it. AI-generated editorial illustration.</figcaption>
      </figure>
      <div className="blog-body">
        <nav className="blog-contents" aria-label="In this digest"><a href="#new">What changed</a><a href="#research">Research signals</a><a href="#vector">Longer-term vector</a><a href="#watch">What to watch</a></nav>
        <div className="blog-callout"><p>Giving an agent a goal leaves many choices open. Which accounts may it touch? Which changes need approval? A useful control makes those limits explicit and gives a trusted system a place to enforce them.</p></div>

        <section id="new" aria-labelledby="new-title">
          <p className="eyebrow">01 / What changed</p><h2 id="new-title">A policy needs somewhere to take effect</h2>
          <h3>December 3 · Salesforce schedules distinct identities and scoped employee access</h3>
          <p>Salesforce announced Agent Identity and Scoped Access for third-party agents acting on behalf of an employee. Administrators can distinguish agent activity and narrow what an agent can access and do. Salesforce says the agent remains within the employee’s permissions and the platform’s existing business rules.</p>
          <p>The announced availability date is December 8. Organization-level access through the Headless Toolkit is expected in early 2027. Agent Memory, also in the announcement, is already generally available; that date does not apply to Agent Identity. The practical test is whether an agent can be given less authority than the person it represents.</p>
          <p className="blog-source"><a href={sources.salesforce}>Salesforce identity announcement and availability · December 3</a></p>

          <h3>December 1 · CrowdStrike extends its OpenShell collaboration toward runtime intervention</h3>
          <p>CrowdStrike and NVIDIA announced plans to bring Falcon Guardian’s AI Kill Switch into OpenShell environments. The extension is intended to let defenders terminate an agent where it executes. Dynamic policy management and native Falcon sensor integration are also described as planned work.</p>
          <p>This broadens the proposed intervention point beyond cutting off model access through a connected gateway. The release gives no general-availability date for the OpenShell extension. Teams evaluating it should ask which running process can be stopped, what access remains elsewhere, and what happens to work already accepted by another service.</p>
          <p className="blog-source"><a href={sources.crowdstrike}>CrowdStrike’s OpenShell collaboration announcement · December 1</a></p>

          <h3>December 1 · Akamai announces agent security across development platforms</h3>
          <p>Akamai introduced Agent Security to discover agents across major platforms, inspect their access, and identify attacks. Purchase availability is planned for the first quarter of 2027. A shared agent record and policy across this product and Workforce Protector form part of its broader vision.</p>
          <p>A consistent inventory could help operators follow an agent as it moves between environments. Enforcement still needs a concrete connection to each environment. A shared policy record is useful when the team can show where a decision blocks an action, and what evidence returns from that point.</p>
          <p className="blog-source"><a href={sources.akamai}>Akamai announcement · December 1; purchase planned for Q1 2027</a></p>
        </section>

        <section id="research" aria-labelledby="research-title">
          <p className="eyebrow">02 / Research signals</p><h2 id="research-title">A checker cannot reliably infer an unstated boundary</h2>
          <p>A new preprint evaluates automatic permission checking in Claude Code, Codex, and Qwen Code. In its development-and-operations benchmark, 132 of 143 actions labeled out of scope depended on restrictions absent from both the request and earlier tool outputs. The authors then added the missing rules, such as which owner’s artifacts could be deleted. On those same recorded actions, miss rates fell from 67–92% to 8–26% across the tested checkers.</p>
          <p>These are results for fixed product versions and a benchmark designed to retain ambiguity. The added rules came from reference answers and were complete by construction. The study does not establish protection against adaptive attacks or show how reliably an organization can obtain and maintain the right rules. It does separate two questions worth testing: whether the policy was available to the checker, and whether the checker followed it. More context or a stronger model did not consistently resolve the missing-scope problem.</p>
          <p className="blog-source"><a href={sources.research}>Explicit authorization scope improves LLM-based permission checking in coding agents · preprint v1</a><br /><a href={sources.paper}>Full paper · fixed-action comparisons and limitations</a></p>
        </section>

        <section id="vector" aria-labelledby="vector-title">
          <p className="eyebrow">03 / Context and direction</p><h2 id="vector-title">Where this is heading</h2>
          <p>Our reading is that the next useful unit of agent governance is a named operating boundary: the resources, actions, and conditions a responsible person has approved. Identity establishes who is acting. Runtime controls give that boundary a place to take effect. Evidence lets someone check whether it held.</p>
          <p>This is also an organizational question. A security team can deploy a gate while a business team leaves the permitted scope implicit. Before automating an approval, agree who owns the rule, how a change reaches the gate, and who can stop the work when those accounts disagree.</p>
        </section>

        <section id="watch" aria-labelledby="watch-title">
          <p className="eyebrow">04 / What to watch</p><h2 id="watch-title">Questions for a boundary test</h2>
          <ul>
            <li>Which resources and operations are explicitly inside the agent’s authority?</li>
            <li>Can the agent’s access be narrower than its user’s access?</li>
            <li>Where does a denial take effect, and which work can it still stop?</li>
            <li>Can an operator connect the policy version, enforcement decision, and resulting effect?</li>
          </ul>
        </section>
        <div><p className="blog-source">Published by AgentAction, which develops controls for agent actions.</p><p><a href="/blog/agentic-iam-digest-2026-11-26">Previous issue (November 20–26)</a> · <a href="/blog">All digests</a></p></div>
      </div>
    </article>
  </main>;
}
