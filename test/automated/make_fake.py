# Rebuilds the fake data:  python test/automated/make_fake.py test/fake-profile.json
import base64, json, sys

def pdf(text):
    stream = f"BT /F1 18 Tf 72 720 Td ({text}) Tj ET".encode()
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = bytearray(b"%PDF-1.4\n"), []
    for number, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    return bytes(out)

stamp = "2026-01-15T12:00:00.000Z"
roles, resumes = [], []
for key, name, filename, answer in [
    ("investment", "Investment Analyst", "Alex-Sample-Investment-Resume.pdf", "I enjoy researching companies and building valuation models. (Fake answer)"),
    ("credit", "Credit Analyst", "Alex-Sample-Credit-Resume.pdf", "I like assessing how likely a borrower is to repay. (Fake answer)"),
]:
    data = pdf(f"FAKE RESUME - Alex Sample - {name}")
    meta = {"id": f"fake-resume-{key}", "filename": filename, "mimeType": "application/pdf", "size": len(data), "addedAt": stamp}
    resumes.append({**meta, "base64": base64.b64encode(data).decode()})
    roles.append({"id": f"fake-role-{key}", "name": name, "resume": meta, "answers": [
        {"id": f"fake-answer-{key}-1", "question": "Why are you interested in this role?", "answer": answer},
        {"id": f"fake-answer-{key}-2", "question": "How did you hear about us?", "answer": "University careers page"},
        # A sensitive question: autofill must still leave it for you.
        {"id": f"fake-answer-{key}-3", "question": "Will you now or in the future require visa sponsorship?", "answer": "No"},
    ]})

backup = {
    "app": "job-autofill-helper", "schemaVersion": 1, "exportedAt": stamp,
    "data": {
        "profile": {"firstName": "Alexandra", "lastName": "Sample", "preferredName": "Alex", "email": "alex.sample@example.com",
                    "phone": "555-0100", "city": "Springfield", "state": "IL",
                    "linkedinUrl": "https://www.linkedin.com/in/example", "websiteUrl": "https://example.com"},
        "education": {"school": "Example State University", "degree": "Bachelor of Science", "major": "Finance",
                      "graduationDate": "2027-05", "gpa": "3.60"},
        "roleProfiles": roles,
        "activeRoleProfileId": roles[0]["id"],
        "tracker": [{"id": "fake-tracker-1", "company": "Example Capital", "jobTitle": "Investment Analyst",
                     "url": "https://example.com/jobs/1", "roleProfileName": "Investment Analyst",
                     "resumeFilename": "Alex-Sample-Investment-Resume.pdf",
                     "answersUsed": [{"label": "First Name", "value": "Alexandra"}],
                     "dateSaved": stamp, "status": "Saved", "notes": "Fake entry for testing."}],
    },
    "resumes": resumes,
}
with open(sys.argv[1], "w", encoding="utf-8", newline="\n") as f:
    json.dump(backup, f, indent=2)
    f.write("\n")
