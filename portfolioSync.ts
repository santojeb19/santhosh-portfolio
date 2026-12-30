import { createDefaultPortfolioData } from './data/defaultPortfolio';
import { generateResumePdf } from './resume/pdfGenerator';
import type {
  AchievementItem,
  CertificationItem,
  EducationItem,
  ExperienceItem,
  PortfolioData,
  ProjectItem,
  SkillGroupType,
  SkillItem,
} from './types/portfolio';

const STORAGE_KEY = 'portfolio_sync_data_v1';
const BROADCAST_CHANNEL = 'portfolio-sync-channel';

type ManagerTab =
  | 'profile'
  | 'skills'
  | 'projects'
  | 'experiences'
  | 'education'
  | 'certifications'
  | 'achievements';

let state: PortfolioData = loadCachedOrDefault();
let backendAvailable = true;
let activeTab: ManagerTab = 'projects';
let editingId: number | null = null;
let statusMessage = '';
let statusError = '';

const bc =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(BROADCAST_CHANNEL) : null;

function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadCachedOrDefault(): PortfolioData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PortfolioData;
      if (parsed && parsed.profile && Array.isArray(parsed.projects)) {
        return parsed;
      }
    }
  } catch {
    // Ignore malformed localStorage cache
  }
  return createDefaultPortfolioData();
}

function saveCache(data: PortfolioData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function formatSyncTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Just now';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

async function syncFromServer(force = false): Promise<PortfolioData> {
  try {
    if (!force && backendAvailable) {
      const meta = await apiRequest<{ version: number }>('/api/portfolio/version');
      if (meta.version === state.meta.version) {
        return state;
      }
    }
    const fresh = await apiRequest<PortfolioData>('/api/portfolio');
    backendAvailable = true;
    applyState(fresh, false);
    return fresh;
  } catch {
    backendAvailable = false;
    return state;
  }
}

function applyState(next: PortfolioData, broadcast = true): void {
  state = next;
  saveCache(next);
  renderAll();
  if (broadcast && bc) {
    bc.postMessage({ type: 'portfolio-updated', version: next.meta.version });
  }
}

function bumpLocalState(summary: string): void {
  const now = new Date().toISOString();
  state = {
    ...state,
    meta: {
      version: (state.meta?.version ?? 1) + 1,
      lastUpdatedAt: now,
      lastChangeSummary: summary,
    },
  };
  applyState(state, true);
}

// ============================================================================
// DOM RENDERERS FOR ALL EXISTING PORTFOLIO SECTIONS + DYNAMIC RESUME
// ============================================================================

function renderHomeSection(): void {
  const p = state.profile;
  const greetingEl = document.querySelector('#home .home-greeting');
  const nameEl = document.getElementById('home-typing-text');
  const degreeEl = document.querySelector('#home .home-degree');
  const subtitleEl = document.querySelector('#home .home-subtitle');
  const introEl = document.querySelector('#home .home-intro');

  if (greetingEl) greetingEl.textContent = p.greeting;
  if (nameEl) nameEl.textContent = p.fullName;
  if (degreeEl) degreeEl.textContent = p.degree;
  if (subtitleEl) subtitleEl.textContent = p.subtitle;
  if (introEl) introEl.textContent = p.summary;

  const waLink = document.querySelector<HTMLAnchorElement>('#home .home-social-link--whatsapp');
  const ghLink = document.querySelector<HTMLAnchorElement>('#home .home-social-link--github');
  const mailLink = document.querySelector<HTMLAnchorElement>('#home .home-social-link--gmail');
  const liLink = document.querySelector<HTMLAnchorElement>('#home .home-social-link--linkedin');

  if (waLink && p.whatsappUrl) waLink.href = p.whatsappUrl;
  if (ghLink && p.githubUrl) ghLink.href = p.githubUrl;
  if (mailLink && p.email) mailLink.href = `mailto:${p.email}`;
  if (liLink && p.linkedinUrl) liLink.href = p.linkedinUrl;
}

function renderAboutSection(): void {
  const p = state.profile;
  const introEl = document.querySelector('#about .about-intro-text');
  const cardNameEl = document.querySelector('#about .about-card-name');
  const cardRoleEl = document.querySelector('#about .about-card-role');

  if (introEl) introEl.textContent = p.aboutBio;
  if (cardNameEl) cardNameEl.textContent = p.displayName;
  if (cardRoleEl) cardRoleEl.textContent = p.degree;

  const infoValues = document.querySelectorAll('#about .about-info-value');
  if (infoValues[0]) infoValues[0].textContent = p.educationSummary;
  if (infoValues[1]) infoValues[1].textContent = p.institution;
  if (infoValues[2]) infoValues[2].textContent = p.location;

  const tagsEl = document.querySelector('#about .about-skill-tags');
  if (tagsEl) {
    tagsEl.innerHTML = (p.coreSkills ?? [])
      .map((s) => `<span class="about-skill-tag">${escapeHtml(s)}</span>`)
      .join('');
  }

  const statCards = document.querySelectorAll('#about .about-stat-card');
  if (statCards[0]) {
    const val = statCards[0].querySelector('.about-stat-value');
    const sub = statCards[0].querySelector('.about-stat-sub');
    if (val) val.textContent = p.institutionShort;
    if (sub) sub.textContent = p.institutionSub;
  }
  if (statCards[1]) {
    const val = statCards[1].querySelector('.about-stat-value');
    const sub = statCards[1].querySelector('.about-stat-sub');
    if (val) val.textContent = String(state.projects.length).padStart(2, '0');
    if (sub) {
      sub.textContent =
        state.projects.length > 0
          ? state.projects
              .slice(0, 2)
              .map((pr) => pr.title)
              .join(' & ')
          : 'No projects added yet';
    }
  }
  if (statCards[2]) {
    const val = statCards[2].querySelector('.about-stat-value');
    const sub = statCards[2].querySelector('.about-stat-sub');
    if (val) val.textContent = String(state.certifications.length).padStart(2, '0');
    if (sub) {
      sub.textContent =
        state.certifications.length > 0
          ? `${state.certifications[0].title} · ${state.certifications[0].issuer}`
          : 'No certifications added yet';
    }
  }
  if (statCards[3]) {
    const val = statCards[3].querySelector('.about-stat-value');
    const sub = statCards[3].querySelector('.about-stat-sub');
    if (val) val.textContent = p.graduationYear;
    if (sub) sub.textContent = p.educationSummary;
  }
}

function getEduSvg(iconType: EducationItem['iconType']): string {
  if (iconType === 'primary') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" /><path d="M8 7h6" /><path d="M8 11h8" /></svg>`;
  }
  if (iconType === 'school') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 8-4 8 4" /><path d="m18 10 4 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8l4-2" /><path d="M14 22v-4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v4" /><path d="M18 5v17" /><path d="M6 5v17" /><circle cx="12" cy="9" r="2" /></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" /></svg>`;
}

function renderEducationSection(): void {
  const container = document.querySelector('#education .edu-milestones');
  if (!container) return;

  const isActive = document.getElementById('education')?.classList.contains('is-active');
  const visibleClass = isActive ? ' is-visible' : '';

  container.innerHTML = state.education
    .map((edu, index) => {
      const side = edu.side || (index % 2 === 0 ? 'left' : 'right');
      const currentClass = edu.isCurrent ? ' edu-milestone--current' : '';
      const iconSvg = getEduSvg(edu.iconType);
      const badgesHtml =
        edu.duration || edu.status
          ? `<div class="edu-badges">
              ${edu.duration ? `<span class="edu-badge edu-badge--duration tabular">${escapeHtml(edu.duration)}</span>` : ''}
              ${edu.status ? `<span class="edu-badge edu-badge--status">${escapeHtml(edu.status)}</span>` : ''}
            </div>`
          : '';

      const qualHtml = edu.qualification
        ? `<div class="edu-detail-item">
            <svg class="edu-detail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
            <div>
              <span class="edu-detail-label">Qualification</span>
              <p class="edu-detail-value edu-detail-value--highlight">${escapeHtml(edu.qualification)}</p>
            </div>
          </div>`
        : '';

      return `
        <div class="edu-milestone edu-milestone--${side}${currentClass}">
          <span class="edu-connector" aria-hidden="true"></span>
          <div class="edu-marker-anchor" aria-hidden="true">
            <div class="edu-marker">
              <span class="edu-marker-ring"></span>
              ${iconSvg}
            </div>
          </div>
          <article class="edu-card reveal${visibleClass}">
            <div class="edu-card-top">
              <span class="edu-milestone-tag">${escapeHtml(edu.tag || `Milestone ${index + 1}`)}</span>
              ${badgesHtml}
            </div>
            <div class="edu-card-header">
              <span class="edu-icon-box" aria-hidden="true">${iconSvg}</span>
              <div>
                <h3 class="edu-degree">${escapeHtml(edu.degree)}</h3>
                <p class="edu-department">${escapeHtml(edu.department)}</p>
              </div>
            </div>
            <div class="edu-details-grid">
              <div class="edu-detail-item">
                <svg class="edu-detail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 21h18" /><path d="M5 21V7l8-4v18" /><path d="M19 21V11l-6-4" />
                </svg>
                <div>
                  <span class="edu-detail-label">Institution</span>
                  <p class="edu-detail-value edu-detail-value--highlight">${escapeHtml(edu.institution)}</p>
                </div>
              </div>
              <div class="edu-detail-item">
                <svg class="edu-detail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" />
                </svg>
                <div>
                  <span class="edu-detail-label">Location</span>
                  <p class="edu-detail-value">${escapeHtml(edu.location)}</p>
                </div>
              </div>
              ${qualHtml}
            </div>
          </article>
        </div>
      `;
    })
    .join('');
}

function getSkillSvg(skill: SkillItem): string {
  const name = skill.name.toLowerCase();
  if (name.includes('html') || name.includes('react') || name.includes('js') || name.includes('python') || name.includes('java') || name.includes('c')) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M4 3h16l-1.5 15.5L12 21l-6.5-2.5L4 3z" /><path d="m9.5 10-2 2 2 2" /><path d="m14.5 10 2 2-2 2" /><path d="m12.8 9-1.6 6" /></svg>`;
  }
  if (name.includes('ai') || name.includes('intelligence')) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3.5a3 3 0 0 0-3 3c-1.5.4-2.5 1.8-2.5 3.4 0 1 .4 1.9 1.1 2.5A3.2 3.2 0 0 0 4 15c0 1.8 1.5 3.3 3.3 3.3.5 1.3 1.7 2.2 3.2 2.2.6 0 1.1-.2 1.5-.5V3.9c-.6-.3-1.5-.4-2.5-.4Z" /><path d="M14.5 3.5a3 3 0 0 1 3 3c1.5.4 2.5 1.8 2.5 3.4 0 1-.4 1.9-1.1 2.5A3.2 3.2 0 0 1 20 15c0 1.8-1.5 3.3-3.3 3.3-.5 1.3-1.7 2.2-3.2 2.2-.6 0-1.1-.2-1.5-.5V3.9c.6-.3 1.5-.4 2.5-.4Z" /><circle cx="8.5" cy="9.5" r="1" fill="currentColor" stroke="none" /><circle cx="15.5" cy="9.5" r="1" fill="currentColor" stroke="none" /><circle cx="8.5" cy="14.5" r="1" fill="currentColor" stroke="none" /><circle cx="15.5" cy="14.5" r="1" fill="currentColor" stroke="none" /></svg>`;
  }
  if (name.includes('excel') || name.includes('data')) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /><path d="M9 3v18" /><path d="M15 9v12" /><path d="M3 15h18" /></svg>`;
  }
  if (skill.groupType === 'language') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 9h8" /><path d="M8 13h5" /></svg>`;
  }
  if (skill.groupType === 'professional') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="6" /><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" /></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></svg>`;
}

function renderSkillsSection(): void {
  const stack = document.querySelector('#skills .skills-vertical-stack');
  if (!stack) return;

  const isActive = document.getElementById('skills')?.classList.contains('is-active');
  const visibleClass = isActive ? ' is-visible' : '';

  const groups: Array<{ type: SkillGroupType; title: string }> = [
    { type: 'technical', title: 'Technical Skills' },
    { type: 'professional', title: 'Professional Skills' },
    { type: 'language', title: 'Languages' },
  ];

  stack.innerHTML = groups
    .map((g) => {
      const items = state.skills.filter((s) => s.groupType === g.type);
      if (items.length === 0) return '';
      return `
        <div class="skills-group">
          <h3 class="skills-group-title reveal${visibleClass}">${escapeHtml(g.title)}</h3>
          <div class="skills-list">
            ${items
              .map(
                (skill) => `
              <article class="skill-card reveal${visibleClass}">
                <span class="skill-icon" aria-hidden="true">${getSkillSvg(skill)}</span>
                <div class="skill-content">
                  <div class="skill-header">
                    <h4 class="skill-name">${escapeHtml(skill.name)}</h4>
                    <span class="skill-category">${escapeHtml(skill.category)}</span>
                  </div>
                  <p class="skill-desc">${escapeHtml(skill.description)}</p>
                </div>
              </article>
            `
              )
              .join('')}
          </div>
        </div>
      `;
    })
    .join('');
}

function renderProjectsSection(): void {
  const grid = document.querySelector('#projects .projects-grid');
  if (!grid) return;

  const isActive = document.getElementById('projects')?.classList.contains('is-active');
  const visibleClass = isActive ? ' is-visible' : '';

  grid.innerHTML = state.projects
    .map((proj, index) => {
      const num = String(index + 1).padStart(2, '0');
      let footerHtml = '';
      if (proj.actionType === 'modal-converter') {
        footerHtml = `
          <div class="project-footer">
            <button type="button" class="project-action" data-project-action="converter">
              ${escapeHtml(proj.actionLabel || 'Try Live Converter')} &rarr;
            </button>
          </div>
        `;
      } else if (proj.actionType === 'anchor' && proj.actionTarget) {
        footerHtml = `
          <div class="project-footer">
            <a href="${escapeHtml(proj.actionTarget)}" class="project-action" data-spa-link="true">
              ${escapeHtml(proj.actionLabel || 'Explore This Site')} &rarr;
            </a>
          </div>
        `;
      } else if (proj.url) {
        footerHtml = `
          <div class="project-footer">
            <a href="${escapeHtml(proj.url)}" target="_blank" rel="noopener noreferrer" class="project-action">
              ${escapeHtml(proj.actionLabel || 'View Project')} &rarr;
            </a>
          </div>
        `;
      }

      return `
        <article class="project-card reveal${visibleClass}">
          <div>
            <p class="project-meta tabular">${num} &middot; ${escapeHtml(proj.meta)}</p>
            <h3 class="project-title">${escapeHtml(proj.title)}</h3>
            <p class="project-desc">${escapeHtml(proj.description)}</p>
          </div>
          ${footerHtml}
        </article>
      `;
    })
    .join('');
}

function renderCertificatesSection(): void {
  const container = document.querySelector('#certificate .container');
  if (!container) return;

  const isActive = document.getElementById('certificate')?.classList.contains('is-active');
  const visibleClass = isActive ? ' is-visible' : '';

  const certsHtml =
    state.certifications.length > 0
      ? state.certifications
          .map(
            (cert) => `
          <article class="certificate-frame reveal${visibleClass}" style="margin-bottom: 18px;">
            <div class="certificate-inner">
              <div class="certificate-info">
                <h3 class="certificate-title">${escapeHtml(cert.title)}</h3>
                <p class="certificate-issuer">${escapeHtml(cert.issuer)}${cert.date ? ` &middot; ${escapeHtml(cert.date)}` : ''}</p>
              </div>
              <button type="button" class="certificate-view-btn" data-cert-id="${cert.id}">
                View Certificate &rarr;
              </button>
            </div>
          </article>
        `
          )
          .join('')
      : `<article class="certificate-frame reveal${visibleClass}"><div class="certificate-inner"><div class="certificate-info"><h3 class="certificate-title">No Certifications Added</h3><p class="certificate-issuer">Use the Portfolio Manager in the Resume section to add certifications.</p></div></div></article>`;

  container.innerHTML = `
    <div class="section-header reveal${visibleClass}">
      <h2 id="certificate-heading" class="section-title">Certificate</h2>
    </div>
    ${certsHtml}
  `;
}

function getAchievementSvg(iconType: AchievementItem['iconType']): string {
  if (iconType === 'trophy') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" /></svg>`;
  }
  if (iconType === 'code') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16" /><path d="m10 9-2 2 2 2m4-4 2 2-2 2" /></svg>`;
  }
  if (iconType === 'conference') {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h20" /><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3" /><path d="m7 21 5-5 5 5" /></svg>`;
  }
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="6" /><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" /></svg>`;
}

function renderAchievementsSection(): void {
  const grid = document.querySelector('#achievements .achievements-grid');
  if (!grid) return;

  const isActive = document.getElementById('achievements')?.classList.contains('is-active');
  const visibleClass = isActive ? ' is-visible' : '';

  grid.innerHTML = state.achievements
    .map((ach) => {
      const goldCard = ach.isGold ? ' achievement-card--gold' : '';
      const goldBadge = ach.isGold ? ' achievement-icon-badge--gold' : '';
      const goldHighlight = ach.isGold ? ' achievement-highlight--gold' : '';
      const hasImage = Boolean(ach.imageUrl);

      return `
        <article class="achievement-card${goldCard} reveal${visibleClass}">
          <div class="achievement-media${hasImage ? '' : ' is-missing'}">
            ${
              hasImage
                ? `<img src="${escapeHtml(ach.imageUrl)}" alt="${escapeHtml(ach.imageAlt || ach.title)}" class="achievement-photo" />`
                : ''
            }
            <div class="achievement-placeholder">
              <span class="achievement-placeholder-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                </svg>
              </span>
              <p class="achievement-placeholder-title">${escapeHtml(ach.placeholderTitle || ach.title)}</p>
              ${ach.imageUrl ? `<span class="achievement-placeholder-path">${escapeHtml(ach.imageUrl)}</span>` : ''}
            </div>
          </div>
          <div class="achievement-body">
            <div class="achievement-top-row">
              <span class="achievement-icon-badge${goldBadge}" aria-hidden="true">${getAchievementSvg(ach.iconType)}</span>
              <span class="achievement-highlight${goldHighlight}">${escapeHtml(ach.highlight)}</span>
            </div>
            <h3 class="achievement-title">${escapeHtml(ach.title)}</h3>
            <p class="achievement-institution">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M22 10v6M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c3 3 9 3 12 0v-5" />
              </svg>
              <span>${escapeHtml(ach.institution)}</span>
            </p>
            <p class="achievement-desc">${escapeHtml(ach.description)}</p>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll<HTMLImageElement>('.achievement-photo').forEach((img) => {
    const markMissing = () => {
      img.closest('.achievement-media')?.classList.add('is-missing');
    };
    img.addEventListener('error', markMissing);
    if (img.complete && img.naturalWidth === 0) {
      markMissing();
    }
  });
}

function renderContactSection(): void {
  const p = state.profile;
  const rows = document.querySelectorAll('#contact .contact-detail-row');
  if (rows[0]) {
    const link = rows[0].querySelector<HTMLAnchorElement>('a.contact-item-value');
    if (link) {
      link.href = `tel:${p.phone}`;
      link.textContent = p.phone;
    }
  }
  if (rows[1]) {
    const link = rows[1].querySelector<HTMLAnchorElement>('a.contact-item-value');
    if (link) {
      link.href = `mailto:${p.email}`;
      link.textContent = p.email;
    }
  }
  if (rows[2]) {
    const val = rows[2].querySelector('.contact-item-value');
    if (val) val.textContent = p.address || p.location;
  }

  const ghCard = document.querySelector<HTMLAnchorElement>('#contact .contact-social-item--github');
  if (ghCard) {
    ghCard.href = p.githubUrl;
    const urlEl = ghCard.querySelector('.contact-social-url');
    if (urlEl) urlEl.textContent = p.githubHandle || p.githubUrl;
  }

  const mailCard = document.querySelector<HTMLAnchorElement>('#contact .contact-social-item--gmail');
  if (mailCard) {
    mailCard.href = `mailto:${p.email}`;
    const urlEl = mailCard.querySelector('.contact-social-url');
    if (urlEl) urlEl.textContent = p.email;
  }

  const liCard = document.querySelector<HTMLAnchorElement>('#contact .contact-social-item--linkedin');
  if (liCard) {
    liCard.href = p.linkedinUrl;
    const urlEl = liCard.querySelector('.contact-social-url');
    if (urlEl) urlEl.textContent = p.linkedinHandle || p.linkedinUrl;
  }

  const waCard = document.querySelector<HTMLAnchorElement>('#contact .contact-social-item--whatsapp');
  if (waCard && p.whatsappUrl) {
    waCard.href = p.whatsappUrl;
  }
}

function renderResumeSection(): void {
  const { profile, skills, projects, experiences, education, certifications, achievements, meta } =
    state;

  const badgeEl = document.getElementById('resume-sync-badge');
  if (badgeEl) {
    const sourceMode = backendAvailable ? 'DB Synced' : 'Local Synced';
    badgeEl.textContent = `${sourceMode} · v${meta.version} · ${formatSyncTime(meta.lastUpdatedAt)}`;
  }

  const summaryNoteEl = document.getElementById('resume-sync-summary');
  if (summaryNoteEl) {
    summaryNoteEl.textContent = meta.lastChangeSummary || 'Synced with portfolio data';
  }

  const sheetEl = document.getElementById('resume-ats-sheet');
  if (!sheetEl) return;

  const technicalNames = Array.from(
    new Set([
      ...(profile.coreSkills ?? []),
      ...skills.filter((s) => s.groupType === 'technical').map((s) => s.name),
    ])
  ).filter(Boolean);
  const professionalNames = skills
    .filter((s) => s.groupType === 'professional')
    .map((s) => s.name)
    .filter(Boolean);
  const languageNames = skills
    .filter((s) => s.groupType === 'language')
    .map((s) => s.name)
    .filter(Boolean);

  const orderedEducation = [...education].reverse();

  const experienceHtml =
    experiences.length > 0
      ? experiences
          .map(
            (exp) => `
          <div class="resume-entry">
            <div class="resume-entry-head">
              <div class="resume-entry-title">${escapeHtml(exp.role)}${exp.company ? ` — <span class="resume-entry-org">${escapeHtml(exp.company)}</span>` : ''}</div>
              <div class="resume-entry-meta tabular">${escapeHtml([exp.duration, exp.location].filter(Boolean).join(' · '))}</div>
            </div>
            ${
              exp.description
                ? `<ul class="resume-bullets">${exp.description
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean)
                    .map((line) => `<li>${escapeHtml(line)}</li>`)
                    .join('')}</ul>`
                : ''
            }
          </div>
        `
          )
          .join('')
      : `<p class="resume-muted-note">Fresher — Available for Software Engineering Internships and Entry-Level Development Roles.</p>`;

  const projectsHtml =
    projects.length > 0
      ? projects
          .map(
            (proj) => `
          <div class="resume-entry">
            <div class="resume-entry-head">
              <div class="resume-entry-title">${escapeHtml(proj.title)}</div>
              <div class="resume-entry-meta">${escapeHtml(proj.meta)}</div>
            </div>
            <ul class="resume-bullets">
              <li>${escapeHtml(proj.description)}</li>
              ${proj.highlights && proj.highlights !== proj.description ? `<li>${escapeHtml(proj.highlights)}</li>` : ''}
            </ul>
            ${proj.url ? `<p class="resume-link-line"><a href="${escapeHtml(proj.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(proj.url)}</a></p>` : ''}
          </div>
        `
          )
          .join('')
      : `<p class="resume-muted-note">No projects added yet.</p>`;

  const educationHtml =
    orderedEducation.length > 0
      ? orderedEducation
          .map(
            (edu) => `
          <div class="resume-entry">
            <div class="resume-entry-head">
              <div class="resume-entry-title">${escapeHtml(edu.degree)}${edu.department && edu.department !== edu.institution ? ` — ${escapeHtml(edu.department)}` : ''}</div>
              <div class="resume-entry-meta tabular">${escapeHtml([edu.duration, edu.status].filter(Boolean).join(' · '))}</div>
            </div>
            <div class="resume-entry-sub">
              <span>${escapeHtml([edu.institution, edu.location].filter(Boolean).join(' · '))}</span>
              ${edu.qualification && edu.qualification !== edu.degree ? `<span class="resume-entry-qual">${escapeHtml(edu.qualification)}</span>` : ''}
            </div>
          </div>
        `
          )
          .join('')
      : `<p class="resume-muted-note">No education entries added yet.</p>`;

  const certsHtml =
    certifications.length > 0
      ? `<ul class="resume-bullets">${certifications
          .map(
            (c) =>
              `<li><strong>${escapeHtml(c.title)}</strong> — ${escapeHtml(c.issuer)}${c.date ? ` (${escapeHtml(c.date)})` : ''}${c.credentialUrl ? ` · <a href="${escapeHtml(c.credentialUrl)}" target="_blank" rel="noopener noreferrer">Credential</a>` : ''}</li>`
          )
          .join('')}</ul>`
      : `<p class="resume-muted-note">No certifications added yet.</p>`;

  const achievementsHtml =
    achievements.length > 0
      ? `<ul class="resume-bullets">${achievements
          .map(
            (a) =>
              `<li><strong>${escapeHtml(a.title)}</strong>${a.highlight ? ` (${escapeHtml(a.highlight)})` : ''} — ${escapeHtml(a.institution)} ${escapeHtml(a.description)}</li>`
          )
          .join('')}</ul>`
      : `<p class="resume-muted-note">No achievements added yet.</p>`;

  sheetEl.innerHTML = `
    <!-- 1. Personal Information & 9. Contact Information -->
    <header class="resume-doc-header">
      <h3 class="resume-doc-name">${escapeHtml(profile.displayName || profile.fullName)}</h3>
      <p class="resume-doc-headline">${escapeHtml([profile.degree, profile.subtitle].filter(Boolean).join(' | '))}</p>
      <div class="resume-doc-contact" aria-label="Contact Information">
        ${profile.phone ? `<span><strong>Phone:</strong> <a href="tel:${escapeHtml(profile.phone)}">${escapeHtml(profile.phone)}</a></span>` : ''}
        ${profile.email ? `<span><strong>Email:</strong> <a href="mailto:${escapeHtml(profile.email)}">${escapeHtml(profile.email)}</a></span>` : ''}
        ${profile.address || profile.location ? `<span><strong>Location:</strong> ${escapeHtml(profile.address || profile.location)}</span>` : ''}
        ${profile.githubUrl ? `<span><strong>GitHub:</strong> <a href="${escapeHtml(profile.githubUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(profile.githubHandle || profile.githubUrl)}</a></span>` : ''}
        ${profile.linkedinUrl ? `<span><strong>LinkedIn:</strong> <a href="${escapeHtml(profile.linkedinUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(profile.linkedinHandle || profile.linkedinUrl)}</a></span>` : ''}
      </div>
    </header>

    <!-- 2. Professional Summary -->
    <section class="resume-doc-section" aria-label="Professional Summary">
      <h4 class="resume-doc-heading">Professional Summary</h4>
      <p class="resume-doc-paragraph">${escapeHtml(profile.summary)}</p>
      ${profile.aboutBio && profile.aboutBio !== profile.summary ? `<p class="resume-doc-paragraph" style="margin-top:6px;">${escapeHtml(profile.aboutBio)}</p>` : ''}
    </section>

    <!-- 3. Technical Skills -->
    <section class="resume-doc-section" aria-label="Technical Skills">
      <h4 class="resume-doc-heading">Technical Skills</h4>
      <div class="resume-skills-rows">
        ${technicalNames.length > 0 ? `<p><strong>Technical &amp; Programming:</strong> ${escapeHtml(technicalNames.join(', '))}</p>` : ''}
        ${professionalNames.length > 0 ? `<p><strong>Professional Skills:</strong> ${escapeHtml(professionalNames.join(', '))}</p>` : ''}
        ${languageNames.length > 0 ? `<p><strong>Languages:</strong> ${escapeHtml(languageNames.join(', '))}</p>` : ''}
      </div>
    </section>

    <!-- 4. Work Experience -->
    <section class="resume-doc-section" aria-label="Work Experience">
      <h4 class="resume-doc-heading">Work Experience</h4>
      ${experienceHtml}
    </section>

    <!-- 5. Projects -->
    <section class="resume-doc-section" aria-label="Projects">
      <h4 class="resume-doc-heading">Projects</h4>
      ${projectsHtml}
    </section>

    <!-- 6. Education -->
    <section class="resume-doc-section" aria-label="Education">
      <h4 class="resume-doc-heading">Education</h4>
      ${educationHtml}
    </section>

    <!-- 7. Certifications -->
    <section class="resume-doc-section" aria-label="Certifications">
      <h4 class="resume-doc-heading">Certifications</h4>
      ${certsHtml}
    </section>

    <!-- 8. Achievements -->
    <section class="resume-doc-section" aria-label="Achievements">
      <h4 class="resume-doc-heading">Achievements</h4>
      ${achievementsHtml}
    </section>
  `;
}

function renderAll(): void {
  renderHomeSection();
  renderAboutSection();
  renderEducationSection();
  renderSkillsSection();
  renderProjectsSection();
  renderCertificatesSection();
  renderAchievementsSection();
  renderContactSection();
  renderResumeSection();
  if (document.getElementById('portfolio-manager-modal')?.classList.contains('is-open')) {
    renderManagerBody();
  }
}

// ============================================================================
// PDF DOWNLOAD (ALWAYS SYNCS LATEST DATABASE DATA FIRST)
// ============================================================================

async function handleDownloadResumePdf(): Promise<void> {
  const btn = document.getElementById('download-resume-pdf-btn') as HTMLButtonElement | null;
  const label = document.getElementById('download-resume-pdf-label');
  if (btn) btn.disabled = true;
  if (label) label.textContent = 'Generating PDF...';

  try {
    await syncFromServer(true);
    let blob: Blob;
    const filenameSlug = (state.profile.fullName || 'Santhosh_Jebaraj')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const fileName = `${filenameSlug}_Resume.pdf`;

    if (backendAvailable) {
      const response = await fetch(`/api/resume/pdf?v=${state.meta.version}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error('Failed to generate resume PDF from server');
      }
      blob = await response.blob();
    } else {
      const bytes = generateResumePdf(state);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      blob = new Blob([copy.buffer], { type: 'application/pdf' });
    }

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
  } catch {
    // Fallback to client-side generation if server PDF fetch fails
    const bytes = generateResumePdf(state);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/pdf' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'Santhosh_Jebaraj_Resume.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
  } finally {
    if (btn) btn.disabled = false;
    if (label) label.textContent = 'Download Resume (PDF)';
  }
}

// ============================================================================
// PORTFOLIO DATA MANAGER MODAL (ADD / EDIT / DELETE WITH LIVE RESUME SYNC)
// ============================================================================

function renderManagerTabs(): void {
  const tabDefs: Array<{ id: ManagerTab; label: string }> = [
    { id: 'projects', label: 'Projects' },
    { id: 'skills', label: 'Skills' },
    { id: 'experiences', label: 'Work Experience' },
    { id: 'education', label: 'Education' },
    { id: 'certifications', label: 'Certifications' },
    { id: 'achievements', label: 'Achievements' },
    { id: 'profile', label: 'Personal & Contact' },
  ];

  const tabsEl = document.getElementById('pm-tabs');
  if (!tabsEl) return;
  tabsEl.innerHTML = tabDefs
    .map(
      (t) =>
        `<button type="button" class="pm-tab${activeTab === t.id ? ' is-active' : ''}" data-pm-tab="${t.id}">${escapeHtml(t.label)}</button>`
    )
    .join('');
}

function renderManagerStatus(): string {
  if (statusError) {
    return `<div class="pm-alert pm-alert--error" role="alert">${escapeHtml(statusError)}</div>`;
  }
  if (statusMessage) {
    return `<div class="pm-alert pm-alert--success" role="status">${escapeHtml(statusMessage)}</div>`;
  }
  return '';
}

function renderProfileForm(): string {
  const p = state.profile;
  return `
    ${renderManagerStatus()}
    <form id="pm-form" data-entity="profile" class="pm-form">
      <div class="pm-grid-2">
        <div class="form-group">
          <label class="form-label" for="pm-fullName">Full Name (Hero &amp; PDF)</label>
          <input class="form-control" id="pm-fullName" name="fullName" value="${escapeHtml(p.fullName)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-displayName">Display Name (Resume Header)</label>
          <input class="form-control" id="pm-displayName" name="displayName" value="${escapeHtml(p.displayName)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-degree">Headline / Degree</label>
          <input class="form-control" id="pm-degree" name="degree" value="${escapeHtml(p.degree)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-subtitle">Subtitle / Target Role</label>
          <input class="form-control" id="pm-subtitle" name="subtitle" value="${escapeHtml(p.subtitle)}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-phone">Phone</label>
          <input class="form-control" id="pm-phone" name="phone" value="${escapeHtml(p.phone)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-email">Email</label>
          <input class="form-control" id="pm-email" name="email" type="email" value="${escapeHtml(p.email)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-location">City / State</label>
          <input class="form-control" id="pm-location" name="location" value="${escapeHtml(p.location)}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-address">Address</label>
          <input class="form-control" id="pm-address" name="address" value="${escapeHtml(p.address)}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-githubUrl">GitHub URL</label>
          <input class="form-control" id="pm-githubUrl" name="githubUrl" value="${escapeHtml(p.githubUrl)}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-linkedinUrl">LinkedIn URL</label>
          <input class="form-control" id="pm-linkedinUrl" name="linkedinUrl" value="${escapeHtml(p.linkedinUrl)}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="pm-coreSkills">Core Skills (comma-separated)</label>
        <input class="form-control" id="pm-coreSkills" name="coreSkills" value="${escapeHtml((p.coreSkills ?? []).join(', '))}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="pm-summary">Professional Summary (Hero &amp; Resume)</label>
        <textarea class="form-control" id="pm-summary" name="summary" required>${escapeHtml(p.summary)}</textarea>
      </div>
      <div class="form-group">
        <label class="form-label" for="pm-aboutBio">About Bio</label>
        <textarea class="form-control" id="pm-aboutBio" name="aboutBio">${escapeHtml(p.aboutBio)}</textarea>
      </div>
      <div class="pm-form-actions">
        <button type="submit" class="btn btn-primary">Save Personal &amp; Contact Info</button>
      </div>
    </form>
  `;
}

function renderListAndForm(): string {
  if (activeTab === 'profile') {
    return renderProfileForm();
  }

  let formHtml = '';
  let itemsHtml = '';

  if (activeTab === 'skills') {
    const current = editingId ? state.skills.find((s) => s.id === editingId) : undefined;
    formHtml = `
      <form id="pm-form" data-entity="skills" class="pm-form">
        <h3 class="pm-subhead">${current ? 'Edit Skill' : 'Add Skill'}</h3>
        <div class="pm-grid-2">
          <div class="form-group">
            <label class="form-label" for="pm-skill-name">Skill Name</label>
            <input class="form-control" id="pm-skill-name" name="name" value="${escapeHtml(current?.name ?? '')}" placeholder="e.g., Python, React, SQL" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-skill-group">Group</label>
            <select class="form-control" id="pm-skill-group" name="groupType">
              <option value="technical" ${current?.groupType === 'technical' || !current ? 'selected' : ''}>Technical Skills</option>
              <option value="professional" ${current?.groupType === 'professional' ? 'selected' : ''}>Professional Skills</option>
              <option value="language" ${current?.groupType === 'language' ? 'selected' : ''}>Languages</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-skill-cat">Category Label</label>
          <input class="form-control" id="pm-skill-cat" name="category" value="${escapeHtml(current?.category ?? 'Technical')}" placeholder="e.g., Technical, Backend, Language" />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-skill-desc">Description</label>
          <textarea class="form-control" id="pm-skill-desc" name="description" placeholder="Brief summary of proficiency...">${escapeHtml(current?.description ?? '')}</textarea>
        </div>
        <div class="pm-form-actions">
          <button type="submit" class="btn btn-primary">${current ? 'Update Skill' : 'Add Skill'}</button>
          ${current ? '<button type="button" class="btn btn-outline" data-pm-cancel="true">Cancel</button>' : ''}
        </div>
      </form>
    `;
    itemsHtml = state.skills
      .map(
        (s) => `
      <div class="pm-item">
        <div>
          <strong>${escapeHtml(s.name)}</strong> <span class="pm-pill">${escapeHtml(s.groupType)} · ${escapeHtml(s.category)}</span>
          <p class="pm-item-desc">${escapeHtml(s.description)}</p>
        </div>
        <div class="pm-item-actions">
          <button type="button" class="pm-btn" data-pm-edit="${s.id}">Edit</button>
          <button type="button" class="pm-btn pm-btn--danger" data-pm-delete="${s.id}">Delete</button>
        </div>
      </div>
    `
      )
      .join('');
  } else if (activeTab === 'projects') {
    const current = editingId ? state.projects.find((p) => p.id === editingId) : undefined;
    formHtml = `
      <form id="pm-form" data-entity="projects" class="pm-form">
        <h3 class="pm-subhead">${current ? 'Edit Project' : 'Add Project'}</h3>
        <div class="pm-grid-2">
          <div class="form-group">
            <label class="form-label" for="pm-proj-title">Project Title</label>
            <input class="form-control" id="pm-proj-title" name="title" value="${escapeHtml(current?.title ?? '')}" placeholder="e.g., Smart Task Manager" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-proj-meta">Tech Stack / Category</label>
            <input class="form-control" id="pm-proj-meta" name="meta" value="${escapeHtml(current?.meta ?? '')}" placeholder="e.g., Python · Flask · SQLite" required />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-proj-desc">Description</label>
          <textarea class="form-control" id="pm-proj-desc" name="description" placeholder="What it does and the problem it solves..." required>${escapeHtml(current?.description ?? '')}</textarea>
        </div>
        <div class="pm-grid-2">
          <div class="form-group">
            <label class="form-label" for="pm-proj-highlights">Resume Bullet / Key Impact (optional)</label>
            <input class="form-control" id="pm-proj-highlights" name="highlights" value="${escapeHtml(current?.highlights ?? '')}" placeholder="e.g., Reduced manual effort by 50%" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-proj-url">Project / GitHub URL (optional)</label>
            <input class="form-control" id="pm-proj-url" name="url" value="${escapeHtml(current?.url ?? '')}" placeholder="https://github.com/..." />
          </div>
        </div>
        <div class="pm-form-actions">
          <button type="submit" class="btn btn-primary">${current ? 'Update Project' : 'Add Project'}</button>
          ${current ? '<button type="button" class="btn btn-outline" data-pm-cancel="true">Cancel</button>' : ''}
        </div>
      </form>
    `;
    itemsHtml = state.projects
      .map(
        (p) => `
      <div class="pm-item">
        <div>
          <strong>${escapeHtml(p.title)}</strong> <span class="pm-pill">${escapeHtml(p.meta)}</span>
          <p class="pm-item-desc">${escapeHtml(p.description)}</p>
        </div>
        <div class="pm-item-actions">
          <button type="button" class="pm-btn" data-pm-edit="${p.id}">Edit</button>
          <button type="button" class="pm-btn pm-btn--danger" data-pm-delete="${p.id}">Delete</button>
        </div>
      </div>
    `
      )
      .join('');
  } else if (activeTab === 'experiences') {
    const current = editingId ? state.experiences.find((e) => e.id === editingId) : undefined;
    formHtml = `
      <form id="pm-form" data-entity="experiences" class="pm-form">
        <h3 class="pm-subhead">${current ? 'Edit Work Experience' : 'Add Work Experience'}</h3>
        <div class="pm-grid-2">
          <div class="form-group">
            <label class="form-label" for="pm-exp-role">Job Title / Role</label>
            <input class="form-control" id="pm-exp-role" name="role" value="${escapeHtml(current?.role ?? '')}" placeholder="e.g., Software Engineering Intern" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-exp-company">Company / Organization</label>
            <input class="form-control" id="pm-exp-company" name="company" value="${escapeHtml(current?.company ?? '')}" placeholder="e.g., TechCorp Solutions" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-exp-duration">Duration</label>
            <input class="form-control" id="pm-exp-duration" name="duration" value="${escapeHtml(current?.duration ?? '')}" placeholder="e.g., May 2026 - Jul 2026" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-exp-location">Location</label>
            <input class="form-control" id="pm-exp-location" name="location" value="${escapeHtml(current?.location ?? '')}" placeholder="e.g., Chennai / Remote" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-exp-desc">Responsibilities &amp; Achievements (one bullet per line)</label>
          <textarea class="form-control" id="pm-exp-desc" name="description" placeholder="Built REST APIs using Node.js...">${escapeHtml(current?.description ?? '')}</textarea>
        </div>
        <div class="pm-form-actions">
          <button type="submit" class="btn btn-primary">${current ? 'Update Experience' : 'Add Experience'}</button>
          ${current ? '<button type="button" class="btn btn-outline" data-pm-cancel="true">Cancel</button>' : ''}
        </div>
      </form>
    `;
    itemsHtml =
      state.experiences.length > 0
        ? state.experiences
            .map(
              (e) => `
          <div class="pm-item">
            <div>
              <strong>${escapeHtml(e.role)}</strong> — ${escapeHtml(e.company)}
              ${e.duration ? `<span class="pm-pill">${escapeHtml(e.duration)}</span>` : ''}
              <p class="pm-item-desc">${escapeHtml(e.description)}</p>
            </div>
            <div class="pm-item-actions">
              <button type="button" class="pm-btn" data-pm-edit="${e.id}">Edit</button>
              <button type="button" class="pm-btn pm-btn--danger" data-pm-delete="${e.id}">Delete</button>
            </div>
          </div>
        `
            )
            .join('')
        : `<p class="pm-empty">No work experience added yet. Add an internship or role above.</p>`;
  } else if (activeTab === 'education') {
    const current = editingId ? state.education.find((e) => e.id === editingId) : undefined;
    formHtml = `
      <form id="pm-form" data-entity="education" class="pm-form">
        <h3 class="pm-subhead">${current ? 'Edit Education' : 'Add Education'}</h3>
        <div class="pm-grid-2">
          <div class="form-group">
            <label class="form-label" for="pm-edu-degree">Degree / Qualification</label>
            <input class="form-control" id="pm-edu-degree" name="degree" value="${escapeHtml(current?.degree ?? '')}" placeholder="e.g., Bachelor of Engineering (B.E.)" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-edu-dept">Department / Stream</label>
            <input class="form-control" id="pm-edu-dept" name="department" value="${escapeHtml(current?.department ?? '')}" placeholder="e.g., Computer Science and Engineering" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-edu-inst">Institution</label>
            <input class="form-control" id="pm-edu-inst" name="institution" value="${escapeHtml(current?.institution ?? '')}" placeholder="e.g., Dr. G.U. Pope College of Engineering" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-edu-loc">Location</label>
            <input class="form-control" id="pm-edu-loc" name="location" value="${escapeHtml(current?.location ?? '')}" placeholder="e.g., Thoothukudi" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-edu-duration">Duration</label>
            <input class="form-control" id="pm-edu-duration" name="duration" value="${escapeHtml(current?.duration ?? '')}" placeholder="e.g., 2024–2028" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-edu-status">Status / Grade</label>
            <input class="form-control" id="pm-edu-status" name="status" value="${escapeHtml(current?.status ?? '')}" placeholder="e.g., Currently Pursuing / 8.8 CGPA" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-edu-tag">Milestone Label</label>
          <input class="form-control" id="pm-edu-tag" name="tag" value="${escapeHtml(current?.tag ?? '')}" placeholder="e.g., Milestone 4 · Certification Program" />
        </div>
        <div class="pm-form-actions">
          <button type="submit" class="btn btn-primary">${current ? 'Update Education' : 'Add Education'}</button>
          ${current ? '<button type="button" class="btn btn-outline" data-pm-cancel="true">Cancel</button>' : ''}
        </div>
      </form>
    `;
    itemsHtml = state.education
      .map(
        (ed) => `
      <div class="pm-item">
        <div>
          <strong>${escapeHtml(ed.degree)}</strong> — ${escapeHtml(ed.institution)}
          ${ed.duration ? `<span class="pm-pill">${escapeHtml(ed.duration)}</span>` : ''}
          <p class="pm-item-desc">${escapeHtml([ed.department, ed.location, ed.status].filter(Boolean).join(' · '))}</p>
        </div>
        <div class="pm-item-actions">
          <button type="button" class="pm-btn" data-pm-edit="${ed.id}">Edit</button>
          <button type="button" class="pm-btn pm-btn--danger" data-pm-delete="${ed.id}">Delete</button>
        </div>
      </div>
    `
      )
      .join('');
  } else if (activeTab === 'certifications') {
    const current = editingId ? state.certifications.find((c) => c.id === editingId) : undefined;
    formHtml = `
      <form id="pm-form" data-entity="certifications" class="pm-form">
        <h3 class="pm-subhead">${current ? 'Edit Certification' : 'Add Certification'}</h3>
        <div class="pm-grid-2">
          <div class="form-group">
            <label class="form-label" for="pm-cert-title">Certification Title</label>
            <input class="form-control" id="pm-cert-title" name="title" value="${escapeHtml(current?.title ?? '')}" placeholder="e.g., Python for Data Science" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-cert-issuer">Issuing Organization</label>
            <input class="form-control" id="pm-cert-issuer" name="issuer" value="${escapeHtml(current?.issuer ?? '')}" placeholder="e.g., Coursera · IBM" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-cert-date">Date (optional)</label>
            <input class="form-control" id="pm-cert-date" name="date" value="${escapeHtml(current?.date ?? '')}" placeholder="e.g., Dec 2026" />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-cert-url">Credential URL (optional)</label>
            <input class="form-control" id="pm-cert-url" name="credentialUrl" value="${escapeHtml(current?.credentialUrl ?? '')}" placeholder="https://..." />
          </div>
        </div>
        <div class="pm-form-actions">
          <button type="submit" class="btn btn-primary">${current ? 'Update Certification' : 'Add Certification'}</button>
          ${current ? '<button type="button" class="btn btn-outline" data-pm-cancel="true">Cancel</button>' : ''}
        </div>
      </form>
    `;
    itemsHtml = state.certifications
      .map(
        (c) => `
      <div class="pm-item">
        <div>
          <strong>${escapeHtml(c.title)}</strong> <span class="pm-pill">${escapeHtml(c.issuer)}</span>
          ${c.date ? `<p class="pm-item-desc">${escapeHtml(c.date)}</p>` : ''}
        </div>
        <div class="pm-item-actions">
          <button type="button" class="pm-btn" data-pm-edit="${c.id}">Edit</button>
          <button type="button" class="pm-btn pm-btn--danger" data-pm-delete="${c.id}">Delete</button>
        </div>
      </div>
    `
      )
      .join('');
  } else if (activeTab === 'achievements') {
    const current = editingId ? state.achievements.find((a) => a.id === editingId) : undefined;
    formHtml = `
      <form id="pm-form" data-entity="achievements" class="pm-form">
        <h3 class="pm-subhead">${current ? 'Edit Achievement' : 'Add Achievement'}</h3>
        <div class="pm-grid-2">
          <div class="form-group">
            <label class="form-label" for="pm-ach-title">Achievement Title</label>
            <input class="form-control" id="pm-ach-title" name="title" value="${escapeHtml(current?.title ?? '')}" placeholder="e.g., Smart India Hackathon Finalist" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="pm-ach-highlight">Badge / Highlight</label>
            <input class="form-control" id="pm-ach-highlight" name="highlight" value="${escapeHtml(current?.highlight ?? '')}" placeholder="e.g., Winner / Finalist" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-ach-inst">Institution / Event</label>
          <input class="form-control" id="pm-ach-inst" name="institution" value="${escapeHtml(current?.institution ?? '')}" placeholder="e.g., Anna University" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="pm-ach-desc">Description</label>
          <textarea class="form-control" id="pm-ach-desc" name="description" placeholder="Details about the achievement..." required>${escapeHtml(current?.description ?? '')}</textarea>
        </div>
        <div class="pm-form-actions">
          <button type="submit" class="btn btn-primary">${current ? 'Update Achievement' : 'Add Achievement'}</button>
          ${current ? '<button type="button" class="btn btn-outline" data-pm-cancel="true">Cancel</button>' : ''}
        </div>
      </form>
    `;
    itemsHtml = state.achievements
      .map(
        (a) => `
      <div class="pm-item">
        <div>
          <strong>${escapeHtml(a.title)}</strong> <span class="pm-pill">${escapeHtml(a.highlight)}</span>
          <p class="pm-item-desc">${escapeHtml(a.institution)} — ${escapeHtml(a.description)}</p>
        </div>
        <div class="pm-item-actions">
          <button type="button" class="pm-btn" data-pm-edit="${a.id}">Edit</button>
          <button type="button" class="pm-btn pm-btn--danger" data-pm-delete="${a.id}">Delete</button>
        </div>
      </div>
    `
      )
      .join('');
  }

  return `
    ${renderManagerStatus()}
    ${formHtml}
    <div class="pm-list-wrap">
      <h3 class="pm-subhead">Saved Entries</h3>
      <div class="pm-list">${itemsHtml}</div>
    </div>
  `;
}

function renderManagerBody(): void {
  renderManagerTabs();
  const bodyEl = document.getElementById('pm-body');
  if (!bodyEl) return;
  bodyEl.innerHTML = renderListAndForm();
}

async function handleManagerSubmit(form: HTMLFormElement): Promise<void> {
  const entity = form.getAttribute('data-entity') as ManagerTab;
  const fd = new FormData(form);
  const payload: Record<string, unknown> = {};
  fd.forEach((value, key) => {
    payload[key] = typeof value === 'string' ? value.trim() : value;
  });

  if (entity === 'profile' && typeof payload.coreSkills === 'string') {
    payload.coreSkills = payload.coreSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  statusError = '';
  statusMessage = '';

  try {
    if (entity === 'profile') {
      if (backendAvailable) {
        const updated = await apiRequest<PortfolioData>('/api/portfolio/profile', {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        applyState(updated);
      } else {
        state = {
          ...state,
          profile: {
            ...state.profile,
            ...(payload as Partial<PortfolioData['profile']>),
            updatedAt: new Date().toISOString(),
          },
        };
        bumpLocalState('Updated personal & contact profile');
      }
      statusMessage = `Personal & contact details saved. Resume auto-updated to v${state.meta.version}.`;
    } else if (editingId !== null) {
      if (backendAvailable) {
        const updated = await apiRequest<PortfolioData>(`/api/portfolio/${entity}/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        applyState(updated);
      } else {
        updateLocalEntity(entity, editingId, payload);
      }
      editingId = null;
      statusMessage = `Entry updated. Resume auto-updated to v${state.meta.version}.`;
    } else {
      if (backendAvailable) {
        const updated = await apiRequest<PortfolioData>(`/api/portfolio/${entity}`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        applyState(updated);
      } else {
        createLocalEntity(entity, payload);
      }
      statusMessage = `New entry added. Resume auto-updated to v${state.meta.version}.`;
    }
  } catch (err) {
    statusError = err instanceof Error ? err.message : 'Unable to save changes.';
  }

  renderManagerBody();
}

async function handleManagerDelete(id: number): Promise<void> {
  if (activeTab === 'profile') return;
  statusError = '';
  statusMessage = '';

  try {
    if (backendAvailable) {
      const updated = await apiRequest<PortfolioData>(`/api/portfolio/${activeTab}/${id}`, {
        method: 'DELETE',
      });
      applyState(updated);
    } else {
      deleteLocalEntity(activeTab, id);
    }
    if (editingId === id) editingId = null;
    statusMessage = `Entry deleted. Resume auto-updated to v${state.meta.version}.`;
  } catch (err) {
    statusError = err instanceof Error ? err.message : 'Unable to delete entry.';
  }

  renderManagerBody();
}

function nextLocalId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
}

function createLocalEntity(entity: Exclude<ManagerTab, 'profile'>, payload: Record<string, unknown>): void {
  const now = new Date().toISOString();
  if (entity === 'skills') {
    const item: SkillItem = {
      id: nextLocalId(state.skills),
      name: String(payload.name ?? ''),
      category: String(payload.category ?? 'Technical'),
      groupType: (payload.groupType as SkillGroupType) || 'technical',
      description: String(payload.description ?? ''),
      sortOrder: state.skills.length + 1,
      updatedAt: now,
    };
    state = { ...state, skills: [...state.skills, item] };
    bumpLocalState(`Added skill: ${item.name}`);
  } else if (entity === 'projects') {
    const url = String(payload.url ?? '');
    const item: ProjectItem = {
      id: nextLocalId(state.projects),
      title: String(payload.title ?? ''),
      meta: String(payload.meta ?? 'Project'),
      description: String(payload.description ?? ''),
      highlights: String(payload.highlights ?? ''),
      url,
      actionLabel: url ? 'View Project' : '',
      actionType: url ? 'external' : 'none',
      actionTarget: url,
      sortOrder: state.projects.length + 1,
      updatedAt: now,
    };
    state = { ...state, projects: [...state.projects, item] };
    bumpLocalState(`Added project: ${item.title}`);
  } else if (entity === 'experiences') {
    const item: ExperienceItem = {
      id: nextLocalId(state.experiences),
      role: String(payload.role ?? ''),
      company: String(payload.company ?? ''),
      duration: String(payload.duration ?? ''),
      location: String(payload.location ?? ''),
      description: String(payload.description ?? ''),
      sortOrder: state.experiences.length + 1,
      updatedAt: now,
    };
    state = { ...state, experiences: [...state.experiences, item] };
    bumpLocalState(`Added work experience: ${item.role}`);
  } else if (entity === 'education') {
    const item: EducationItem = {
      id: nextLocalId(state.education),
      tag: String(payload.tag || `Milestone ${state.education.length + 1}`),
      degree: String(payload.degree ?? ''),
      department: String(payload.department ?? payload.institution ?? ''),
      institution: String(payload.institution ?? ''),
      location: String(payload.location ?? ''),
      qualification: String(payload.degree ?? ''),
      duration: String(payload.duration ?? ''),
      status: String(payload.status ?? ''),
      isCurrent: Boolean(payload.status && String(payload.status).toLowerCase().includes('pursuing')),
      side: state.education.length % 2 === 0 ? 'left' : 'right',
      iconType: 'college',
      sortOrder: state.education.length + 1,
      updatedAt: now,
    };
    state = { ...state, education: [...state.education, item] };
    bumpLocalState(`Added education: ${item.degree}`);
  } else if (entity === 'certifications') {
    const item: CertificationItem = {
      id: nextLocalId(state.certifications),
      title: String(payload.title ?? ''),
      issuer: String(payload.issuer ?? ''),
      date: String(payload.date ?? ''),
      credentialUrl: String(payload.credentialUrl ?? ''),
      imageUrl: '',
      sortOrder: state.certifications.length + 1,
      updatedAt: now,
    };
    state = { ...state, certifications: [...state.certifications, item] };
    bumpLocalState(`Added certification: ${item.title}`);
  } else if (entity === 'achievements') {
    const item: AchievementItem = {
      id: nextLocalId(state.achievements),
      title: String(payload.title ?? ''),
      institution: String(payload.institution ?? ''),
      highlight: String(payload.highlight ?? 'Achievement'),
      description: String(payload.description ?? ''),
      imageUrl: '',
      imageAlt: String(payload.title ?? ''),
      placeholderTitle: String(payload.title ?? ''),
      isGold: false,
      iconType: 'award',
      sortOrder: state.achievements.length + 1,
      updatedAt: now,
    };
    state = { ...state, achievements: [...state.achievements, item] };
    bumpLocalState(`Added achievement: ${item.title}`);
  }
}

function updateLocalEntity(
  entity: Exclude<ManagerTab, 'profile'>,
  id: number,
  payload: Record<string, unknown>
): void {
  const now = new Date().toISOString();
  const list = state[entity] as Array<{ id: number }>;
  const updated = list.map((item) => (item.id === id ? { ...item, ...payload, updatedAt: now } : item));
  state = { ...state, [entity]: updated };
  bumpLocalState(`Updated ${entity} entry`);
}

function deleteLocalEntity(entity: Exclude<ManagerTab, 'profile'>, id: number): void {
  const list = state[entity] as Array<{ id: number }>;
  state = { ...state, [entity]: list.filter((item) => item.id !== id) };
  bumpLocalState(`Deleted ${entity} entry`);
}

// ============================================================================
// EVENT WIRING & INITIALIZATION
// ============================================================================

function openManagerModal(initialTab?: ManagerTab): void {
  if (initialTab) activeTab = initialTab;
  editingId = null;
  statusError = '';
  statusMessage = '';
  renderManagerBody();
  document.getElementById('portfolio-manager-modal')?.classList.add('is-open');
}

function closeManagerModal(): void {
  document.getElementById('portfolio-manager-modal')?.classList.remove('is-open');
}

function bindEvents(): void {
  // Delegated click for Projects (handles dynamically rendered Temperature Converter button & SPA links)
  document.querySelector('#projects .projects-grid')?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const converterBtn = target?.closest<HTMLElement>('[data-project-action="converter"]');
    if (converterBtn) {
      document.getElementById('converter-modal')?.classList.add('is-open');
      document.getElementById('input-celsius')?.focus();
      return;
    }
    const spaAnchor = target?.closest<HTMLAnchorElement>('a[data-spa-link="true"]');
    if (spaAnchor) {
      const href = spaAnchor.getAttribute('href');
      if (href && href.startsWith('#')) {
        event.preventDefault();
        window.location.hash = href;
      }
    }
  });

  // Delegated click for Certificates (supports newly added certificates dynamically)
  document.getElementById('certificate')?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLButtonElement>('[data-cert-id]');
    if (!btn) return;
    const certId = Number(btn.getAttribute('data-cert-id'));
    const cert = state.certifications.find((c) => c.id === certId);
    if (!cert) return;

    const modalTitle = document.getElementById('certificate-modal-title');
    const modalIssuer = document.querySelector('#certificate-modal .project-meta');
    const modalImg = document.getElementById('certificate-modal-img') as HTMLImageElement | null;
    const modalViewport = document.getElementById('certificate-modal-viewport');
    const certModal = document.getElementById('certificate-modal');

    if (modalTitle) modalTitle.textContent = cert.title;
    if (modalIssuer) {
      modalIssuer.textContent = [cert.issuer, cert.date].filter(Boolean).join(' · ');
    }
    if (modalImg && modalViewport) {
      if (cert.imageUrl) {
        modalImg.style.display = 'block';
        modalImg.src = cert.imageUrl;
        modalImg.alt = `${cert.title} certificate issued by ${cert.issuer}`;
      } else {
        modalImg.style.display = 'none';
      }
      const existingFallback = document.getElementById('cert-dynamic-fallback');
      existingFallback?.remove();
      if (!cert.imageUrl) {
        const card = document.createElement('div');
        card.id = 'cert-dynamic-fallback';
        card.className = 'cert-dynamic-fallback';
        card.innerHTML = `
          <h3>${escapeHtml(cert.title)}</h3>
          <p>Issued by ${escapeHtml(cert.issuer)}${cert.date ? ` (${escapeHtml(cert.date)})` : ''}</p>
          ${cert.credentialUrl ? `<a href="${escapeHtml(cert.credentialUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Verify Credential</a>` : ''}
        `;
        modalViewport.appendChild(card);
      }
    }
    certModal?.classList.add('is-open');
    document.getElementById('close-certificate-modal')?.focus();
  });

  // Resume action buttons
  document.getElementById('download-resume-pdf-btn')?.addEventListener('click', () => {
    void handleDownloadResumePdf();
  });

  document.getElementById('open-portfolio-manager-btn')?.addEventListener('click', () => {
    openManagerModal();
  });

  document.getElementById('sync-resume-now-btn')?.addEventListener('click', () => {
    void syncFromServer(true);
  });

  // Portfolio Manager modal events
  const managerModal = document.getElementById('portfolio-manager-modal');
  document.getElementById('close-portfolio-manager')?.addEventListener('click', closeManagerModal);

  managerModal?.addEventListener('click', (event) => {
    if (event.target === managerModal) {
      closeManagerModal();
      return;
    }
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const tabBtn = target.closest<HTMLElement>('[data-pm-tab]');
    if (tabBtn) {
      activeTab = tabBtn.getAttribute('data-pm-tab') as ManagerTab;
      editingId = null;
      statusError = '';
      statusMessage = '';
      renderManagerBody();
      return;
    }

    const editBtn = target.closest<HTMLElement>('[data-pm-edit]');
    if (editBtn) {
      editingId = Number(editBtn.getAttribute('data-pm-edit'));
      statusError = '';
      statusMessage = '';
      renderManagerBody();
      return;
    }

    const deleteBtn = target.closest<HTMLElement>('[data-pm-delete]');
    if (deleteBtn) {
      const id = Number(deleteBtn.getAttribute('data-pm-delete'));
      void handleManagerDelete(id);
      return;
    }

    if (target.closest('[data-pm-cancel="true"]')) {
      editingId = null;
      statusError = '';
      statusMessage = '';
      renderManagerBody();
    }
  });

  managerModal?.addEventListener('submit', (event) => {
    const form = event.target as HTMLFormElement | null;
    if (!form || form.id !== 'pm-form') return;
    event.preventDefault();
    void handleManagerSubmit(form);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && managerModal?.classList.contains('is-open')) {
      closeManagerModal();
    }
  });

  // Cross-tab and background database synchronization
  bc?.addEventListener('message', (event) => {
    if (event.data?.type === 'portfolio-updated') {
      void syncFromServer(true);
    }
  });

  window.addEventListener('focus', () => {
    void syncFromServer(false);
  });

  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#resume') {
      void syncFromServer(false);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void syncFromServer(false);
    }
  });

  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void syncFromServer(false);
    }
  }, 5000);
}

async function initPortfolioSync(): Promise<void> {
  renderAll();
  bindEvents();
  await syncFromServer(true);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    void initPortfolioSync();
  });
} else {
  void initPortfolioSync();
}
