export const dynamic = "force-dynamic";

export default function Home() {
  const username = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "");
  const validUsername = username && /^[A-Za-z0-9_]{5,32}$/.test(username) ? username : null;

  return (
    <main style={{ maxWidth: 680, margin: "0 auto", padding: "72px 24px" }}>
      <p style={{ color: "#3949ab", fontWeight: 700 }}>Telegram bot for IT and IS students</p>
      <h1 style={{ fontSize: 44, lineHeight: 1.15 }}>Capstone Generator</h1>
      <p style={{ fontSize: 19 }}>
        Answer four questions about your capstone project and receive a complete
        Chapter 1 draft, plus an editable Word document.
      </p>
      {validUsername && (
        <p>
          <a
            href={"https://t.me/" + validUsername}
            style={{
              display: "inline-block",
              background: "#243b9b",
              color: "#fff",
              padding: "12px 20px",
              borderRadius: 8,
              textDecoration: "none",
            }}
          >
            Open in Telegram
          </a>
        </p>
      )}
      <ul>
        <li><code>/start</code> — Choose an industry, project type, and tech stack</li>
        <li><code>/random</code> — Get a random capstone idea</li>
        <li><code>/chapter1</code> — Draft your Chapter 1</li>
        <li><code>/idea</code> — Find a capstone project idea</li>
        <li><code>/cancel</code> — Stop the current conversation</li>
      </ul>
      <p>Review generated drafts with your adviser and add verified sources before submitting.</p>
      <footer style={{ marginTop: 48 }}>
        Created by <a href="https://github.com/devA1drin">Aldrin Navarro (devA1drin)</a>
      </footer>
    </main>
  );
}
