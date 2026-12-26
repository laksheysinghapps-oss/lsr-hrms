// First drafts of the three letters. HR can edit every word before the PDF is made.
const day = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const rs = n => 'Rs. ' + Number(n).toLocaleString('en-IN');
export const LETTERS = { offer: 'Offer letter', appointment: 'Appointment letter', experience: 'Experience letter' };
// How the experience letter speaks about the person. HR chooses; it is never guessed from a name.
export const ADDRESS = {
  Mr: { label: 'Mr. (he, his)', title: 'Mr. ', they: 'he', them: 'him', their: 'his', have: 'has' },
  Ms: { label: 'Ms. (she, her)', title: 'Ms. ', they: 'she', them: 'her', their: 'her', have: 'has' },
  none: { label: 'No title (they, their)', title: '', they: 'they', them: 'them', their: 'their', have: 'have' },
};

// f: what HR typed. c: { company, name, code, parts (salary split), weekOff, leave, hours }
export function draft(kind, f, c) {
  const job = `${f.designation}${f.department ? ` in the ${f.department} department` : ''}`;
  const sign = `For ${c.company}\n\n\n\n${f.signatory_name}\n${f.signatory_title}`;
  if (kind === 'experience') {
    const { title, they, them, their, have } = ADDRESS[f.address], They = they[0].toUpperCase() + they.slice(1), office = `${c.company}, Gurugram`;
    const contact = [f.contact_phone, f.contact_email].filter(Boolean).join(' | ');
    return `^ TO WHOMSOEVER IT MAY CONCERN


# Experience Letter
**Date:** ${f.date.split('-').reverse().join('/')}

This is to certify that **${title}${c.name}** was employed with **${office}** from **${day(f.joining_date)}** to **${day(f.exit_date)}**.

During ${their} tenure with us, ${they} worked in the capacity of **${f.designation}**${f.department ? ` in the **${f.department}** department` : ''}.

During the period of ${their} employment, we found ${them} to be sincere, hardworking, and professional in ${their} conduct. ${They} ${have} completed all ${their} responsibilities and ${have} been duly relieved from ${their} duties with effect from **${day(f.exit_date)}**.

We wish ${them} all the best for ${their} future endeavours.

For **${c.company}**



${f.signatory_name ? `**${f.signatory_name}**\n` : ''}**${f.signatory_title}**
**${office}**${contact ? `\n**Contact:** ${contact}` : ''}`;
  }

  const salary = `Total salary: ${rs(f.salary)} a month
Basic Salary: ${rs(c.parts.basic)}
House Rent Allowance (HRA): ${rs(c.parts.hra)}
Other Allowance: ${rs(c.parts.other)}
Income tax is deducted if the law requires it.`;
  const probation = +f.probation_months ? `${f.probation_months} month${+f.probation_months > 1 ? 's' : ''} from the joining date` : '';
  const notice = +f.notice_days ? `${f.notice_days} days` : '';
  const accept = `Name: ${c.name}\n\nSignature: ______________________________     Date: ____________________`;

  if (kind === 'offer') return `# Offer Letter

Date: ${day(f.date)}

Dear ${c.name},

We are pleased to offer you the position of ${job} at ${c.company}.

# Joining
Joining date: ${day(f.joining_date)}
Place of work: ${f.work_place}${f.reports_to ? `\nReporting to: ${f.reports_to}` : ''}

# Salary
${salary}

# Main terms${probation ? `\nProbation: ${probation}` : ''}${notice ? `\nNotice period: ${notice}, by you or by the company` : ''}
Weekly off: ${c.weekOff}
Leave: ${c.leave}

Please sign and return a copy of this letter by ${day(f.accept_by)} to accept this offer. You will receive an appointment letter with the full terms when you join.

We look forward to working with you.

${sign}

# Acceptance
I accept this offer and will join on ${day(f.joining_date)}.

${accept}`;

  const clauses = [
    ['Position', `You are appointed as ${job}.${f.reports_to ? ` You will report to ${f.reports_to}.` : ''} Your duties may change with the needs of the business.`],
    ['Joining date and place', `Your appointment starts on ${day(f.joining_date)}. Your place of work is ${f.work_place}.`],
    ['Salary', `${salary}\nSalary is paid monthly by bank transfer. Unpaid leave and absence reduce the salary for that month.`],
    ['Working hours and week off', `${c.hours} Weekly off: ${c.weekOff}. Attendance is recorded in the company's HRMS app.`],
    ['Leave', `${c.leave} Leave must be requested in the HRMS app and approved. Company holidays are listed in the app.`],
    probation && ['Probation', `You will be on probation for ${probation}.`],
    ['Confidentiality', `You must not share client details, prices, business plans or other private company information with anyone outside the company, during or after your employment.`],
    ['Company property', `You must take care of company property and return all of it, along with documents and data, on or before your last working day.`],
    notice && ['Ending the employment', `You or the company may end this employment by giving ${notice} written notice. The company may end it without notice for serious misconduct, as the law allows.`],
  ].filter(Boolean);
  return `# Appointment Letter

Date: ${day(f.date)}

Dear ${c.name},

We are pleased to confirm your appointment with ${c.company} (employee code ${c.code}) on the terms below.

${clauses.map(([t, b], i) => `# ${i + 1}. ${t}\n${b}`).join('\n\n')}

Please sign and return a copy of this letter to show that you accept these terms.

${sign}

# Acceptance
I have read and accept these terms.

${accept}`;
}
