from docx import Document
from docx.shared import Pt

doc = Document()
doc.add_heading("Imported Field Notes", level=1)
p = doc.add_paragraph("A short brief with ")
r = p.add_run("bold text"); r.bold = True
p.add_run(", ")
r = p.add_run("italic text"); r.italic = True
p.add_run(", and ")
r = p.add_run("underlined text"); r.underline = True
p.add_run(".")

doc.add_heading("Checklist", level=2)
doc.add_paragraph("Confirm the partner list", style="List Bullet")
doc.add_paragraph("Send the calendar invite", style="List Bullet")
doc.add_paragraph("Draft the launch note", style="List Number")
doc.add_paragraph("Review with the team", style="List Number")

doc.add_heading("Deeper heading", level=4)
doc.add_paragraph("A closing paragraph with a link.")

doc.save("tests/fixtures/sample.docx")
print("fixture written")
