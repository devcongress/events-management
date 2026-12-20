import { describe, expect, it } from 'vitest';
import { conferenceUpdateEmail } from './conference-update';

describe('conferenceUpdateEmail', () => {
  it('renders a branded HTML email with a standalone CTA button and plain text fallback', () => {
    const email = conferenceUpdateEmail({
      recipientName: 'Ada',
      subject: 'Thank you for making DevCon26 special',
      audienceScope: 'all_community',
      body: [
        'Yesterday was a success.',
        '[Join DevCongress Slack](https://join.slack.com/t/devcongress-community/shared_invite/zt-test)',
        'Read more at https://devcongress.org.',
      ].join('\n\n'),
    });

    expect(email.html).toContain('https://devcongress.org/images/logo-nav%402x.png');
    expect(email.html).toContain('Community update');
    expect(email.html).toContain('Hi Ada,');
    expect(email.html).toContain('background:#E8117F');
    expect(email.html).toContain('href="https://join.slack.com/t/devcongress-community/shared_invite/zt-test"');
    expect(email.html).toContain('Join DevCongress Slack');
    expect(email.html).toContain('href="https://devcongress.org/"');
    expect(email.html).toContain('An update from DevCongress for DevCon26.');

    expect(email.text).toContain('Hi Ada,');
    expect(email.text).toContain('Join DevCongress Slack: https://join.slack.com/t/devcongress-community/shared_invite/zt-test');
    expect(email.text).toContain('An update from DevCongress for DevCon26.');
  });

  it('escapes raw HTML and ignores unsafe link schemes', () => {
    const email = conferenceUpdateEmail({
      recipientName: '<script>alert(1)</script>',
      subject: 'Update <b>now</b>',
      audienceScope: 'attendees',
      body: 'Hello [click](javascript:alert(1)) and <img src=x onerror=alert(1)>.',
    });

    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<img src=x');
    expect(email.html).not.toContain('href="javascript:');
    expect(email.html).toContain('Attendee update');
    expect(email.html).toContain('An update about your DevCon26 registration.');
  });
});
