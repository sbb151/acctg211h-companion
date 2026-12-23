-- Adds the figure script and stylesheet to any HTML page that contains a companion figure.
-- The image inside the div stays in place for PDF output and for readers without JavaScript.
-- Raise the version after editing the script or stylesheet so browsers fetch the new copy.
function Div(div)
  if FORMAT:match('html') and div.classes:includes('companion-figure') then
    quarto.doc.add_html_dependency({
      name = 'companion-figures',
      version = '1.4.0',
      scripts = {{path = 'companion-figures.js', afterBody = true}},
      stylesheets = {'companion-figures.css'}
    })
  end
  return nil
end
