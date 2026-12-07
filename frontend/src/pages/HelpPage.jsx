import React from "react";
import {
  ActivityIcon,
  ArrowRightIcon,
  ChartIcon,
  DocumentsIcon,
  MessageIcon,
  WorkspaceIcon,
} from "../components/Icons";

export default function HelpPage({ onNavigate }) {
  return (
    <section className="help-view" aria-label="Help and documentation">
      <div className="help-grid">
        <article className="saas-card">
          <div className="saas-card-header">
            <div>
              <h2>About IntelliQuery</h2>
              <p>
                Document-grounded Retrieval-Augmented Generation (RAG) and
                structured CSV analytics powered by a 6-agent orchestrator.
              </p>
            </div>
          </div>

          <div className="help-facts">
            <div className="help-fact-item">
              <span className="help-fact-icon" aria-hidden="true">
                <DocumentsIcon size={17} />
              </span>
              <div>
                <strong>Supported Document Formats</strong>
                <p>
                  Upload PDF, DOCX, TXT, Markdown (<code>.md</code>), and CSV
                  files up to 15 MB. Uploaded files are isolated per account and
                  deduplicated using SHA-256 content fingerprints.
                </p>
              </div>
            </div>

            <div className="help-fact-item">
              <span className="help-fact-icon" aria-hidden="true">
                <ChartIcon size={17} />
              </span>
              <div>
                <strong>Structured CSV Analytics</strong>
                <p>
                  Ask statistical questions (overview, mean, median, missing
                  values, duplicates, correlation, grouped comparisons, and
                  top/bottom rankings) executed deterministically with pandas.
                </p>
              </div>
            </div>

            <div className="help-fact-item">
              <span className="help-fact-icon" aria-hidden="true">
                <ActivityIcon size={17} />
              </span>
              <div>
                <strong>6-Agent Execution Pipeline</strong>
                <p>
                  Queries run through Query Understanding, Conversation Memory,
                  Clarification, Structured Data or FAISS Retrieval, and
                  Response Generation with traceable status telemetry.
                </p>
              </div>
            </div>

            <div className="help-fact-item">
              <span className="help-fact-icon" aria-hidden="true">
                <MessageIcon size={17} />
              </span>
              <div>
                <strong>WhatsApp Integration</strong>
                <p>
                  Generate an 8-digit single-use linking code and send{" "}
                  <code>LINK &lt;code&gt;</code> to your configured WhatsApp
                  Business number to query your documents from WhatsApp.
                </p>
              </div>
            </div>
          </div>
        </article>

        <article className="saas-card">
          <div className="saas-card-header">
            <div>
              <h2>Workspace Shortcuts</h2>
              <p>Jump directly to functional workspace sections.</p>
            </div>
          </div>

          <div className="quick-actions-list">
            <button
              type="button"
              className="quick-action-item"
              onClick={() => onNavigate("workspace")}
            >
              <span className="quick-action-icon" aria-hidden="true">
                <WorkspaceIcon size={16} />
              </span>
              <span className="quick-action-copy">
                <strong>Chat Workspace</strong>
                <small>Manage conversations, send prompts, and inspect citations</small>
              </span>
              <ArrowRightIcon size={15} className="quick-action-arrow" />
            </button>

            <button
              type="button"
              className="quick-action-item"
              onClick={() => onNavigate("documents")}
            >
              <span className="quick-action-icon" aria-hidden="true">
                <DocumentsIcon size={16} />
              </span>
              <span className="quick-action-copy">
                <strong>Document Library</strong>
                <small>Upload, inspect chunk counts, scope, or delete files</small>
              </span>
              <ArrowRightIcon size={15} className="quick-action-arrow" />
            </button>

            <button
              type="button"
              className="quick-action-item"
              onClick={() => onNavigate("analytics")}
            >
              <span className="quick-action-icon" aria-hidden="true">
                <ChartIcon size={16} />
              </span>
              <span className="quick-action-copy">
                <strong>CSV Analytics</strong>
                <small>Run statistical overviews and visual breakdowns</small>
              </span>
              <ArrowRightIcon size={15} className="quick-action-arrow" />
            </button>

            <button
              type="button"
              className="quick-action-item"
              onClick={() => onNavigate("profile")}
            >
              <span className="quick-action-icon" aria-hidden="true">
                <ActivityIcon size={16} />
              </span>
              <span className="quick-action-copy">
                <strong>Profile &amp; Account</strong>
                <small>Update your name, phone number, and profile picture</small>
              </span>
              <ArrowRightIcon size={15} className="quick-action-arrow" />
            </button>
          </div>
        </article>
      </div>
    </section>
  );
}
