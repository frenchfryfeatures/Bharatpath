import type { Posting } from '../types/job';
export function postingRows(
  p: Posting | undefined,
  period?: string,
): [string, string][] {
  if (!p) return [];
  const money = (n: number) => '₹' + (n / 100).toLocaleString('en-IN');
  const rows: [string, string][] = [];
  const add = (name: string, value?: string | null) => {
    if (value) rows.push([name, value]);
  };
  add('Hiring for', p.client_company);
  add(
    'Workplace',
    [p.unit, p.address, p.landmark, p.locality, p.state, p.pin]
      .filter(Boolean)
      .join(', '),
  );
  add('Work region', p.territory);
  add(
    'Office attendance',
    p.office_days ? p.office_days + ' days per week' : '',
  );
  add(
    'Schedule',
    [
      p.schedule_start && p.schedule_end
        ? p.schedule_start + ' – ' + p.schedule_end
        : '',
      p.flexible ? 'Flexible hours' : '',
      p.working_days ? p.working_days + ' days per week' : '',
      p.weekly_off ? 'Days off · ' + p.weekly_off : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );
  add(
    'Location preference',
    [
      p.accepts_relocation === true
        ? 'Relocating applicants welcome'
        : p.accepts_relocation === false
          ? 'Local candidates preferred'
          : '',
      p.radius_km ? 'Preferred radius ' + p.radius_km + ' km' : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );
  if (p.incentive_max_minor != null)
    add(
      'Variable incentive',
      money(p.incentive_min_minor || 0) +
        ' – ' +
        money(p.incentive_max_minor) +
        ' ' +
        (period || '').toLowerCase() +
        ' · not guaranteed',
    );
  add('Incentive calculation', p.incentive_basis);
  add('Applicant fees', p.candidate_fee === false ? 'No fees or deposits' : '');
  add(
    'Experience',
    p.experience === 'ANY'
      ? 'Freshers and experienced applicants'
      : p.experience === 'FRESHER'
        ? 'Freshers only'
        : p.experience === 'EXPERIENCED'
          ? 'Experienced applicants only'
          : '',
  );
  add(
    'Relevant experience',
    p.relevant_months ? p.relevant_months + ' months' : '',
  );
  add('Degrees accepted', p.degrees.join(' or '));
  add('Preferred industries', p.industries.join(', '));
  add('English', p.english);
  add('Language requirements', p.languages.join('; '));
  add('Candidate must have', p.equipment.join(', '));
  add('Company provides', p.supplied.join(', '));
  add('Interview methods', p.interviews.join(', '));
  if (p.interviews.includes('Walk-in') && p.walk_dates.length) {
    add(
      'Walk-in dates',
      p.walk_dates
        .map((v) =>
          new Date(v + 'T12:00:00').toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
        )
        .join(', '),
    );
    add(
      'Walk-in hours',
      [p.walk_start, p.walk_end].filter(Boolean).join(' – ') + ' IST',
    );
    add('Venue', p.venue);
    add('Ask for', p.contact);
    add('Bring', p.documents.join(', '));
    add(
      'Registration',
      p.registration ? 'Advance registration required' : 'Walk in directly',
    );
    add('Daily capacity', p.capacity ? String(p.capacity) : '');
    add('Instructions', p.instructions);
  }
  return rows;
}
