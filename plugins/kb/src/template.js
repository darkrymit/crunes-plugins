import Mustache from './mustache.js'

/* Mustache, except that a name without a value is an error on every level instead of an empty text:
 * a page that silently lost a fact reads as if there were none. */
class StrictContext extends Mustache.Context {
  push(view) {
    return new StrictContext(view, this)
  }
  lookup(name) {
    const value = super.lookup(name)
    if (value === undefined) throw new Error(`no value for {{${name}}}`)
    return value
  }
}

class StrictWriter extends Mustache.Writer {
  unescapedValue(token, context) {
    const value = context.lookup(token[1])
    if (value === null) throw new Error(`no value for {{${token[1]}}}`)
    return String(value)
  }
  escapedValue(token, context) {
    return this.unescapedValue(token, context)
  }
  renderPartial(token) {
    throw new Error(`{{>${token[1]}}}: a page cannot include another`)
  }
}

const writer = new StrictWriter()

/* Nothing is escaped: the result is Markdown, not HTML. */
export const fill = (text, values) => writer.render(text, new StrictContext(values))
