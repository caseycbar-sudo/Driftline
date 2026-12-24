"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SIDES, type CookbookSide, type Recipe } from "./recipes";
import { scaleIngredients } from "../portal/grocery-list";
import "./cookbook.css";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import "../home.css";
import "../coast-edition.css";
import {useFoodIdeas,toggleFoodIdea,MAX_IDEAS} from "../public-shortlist";
import FoodIdeas from "../FoodIdeas";
import { smallImage } from "../site-config";
import DishPhoto from "../DishPhoto";
import { effortOf, isDessert } from "../visit-plan";

const signInHere = () => `/signin?return_to=${encodeURIComponent(window.location.pathname + window.location.search)}`;

const HERO: Record<CookbookSide, { kicker: string; title: [string, string]; lede: string; choose: string; chosen: string; countLabel: string }> = {
  "meal-prep": {
    kicker: "WEEKLY MEAL PREP",
    title: ["Weekly meal prep", "menu ideas."],
    lede: "Save dishes you'd like Casey to cook. Open a recipe to see the ingredients and allergens. No account needed.",
    choose: "Add to my food ideas",
    chosen: "On my list ✓",
    countLabel: "ideas for your week",
  },
  "private-chef": {
    kicker: "PRIVATE CHEF DINNERS",
    title: ["Private chef", "dinner menu ideas."],
    lede: "Save dishes you'd love at your dinner. See ingredients, allergens and recipes. No date or account needed.",
    choose: "Add to my food ideas",
    chosen: "On my list ✓",
    countLabel: "ideas for your dinner",
  },
};

export default function CookbookClient({
  recipes,
  initialRecipeId = 0,
  initialSide = "meal-prep",
  startAddingRecipe = false,
}: {
  recipes: Recipe[];
  initialRecipeId?: number;
  initialSide?: CookbookSide;
  startAddingRecipe?: boolean;
}) {
  // ?recipe=12 opens that dish on its own side; otherwise ?side= picks the side.
  const requested = recipes.find((r) => r.id === initialRecipeId);
  const startSide = requested ? requested.side : initialSide;
  const startRecipe = requested ?? recipes.find((r) => r.side === startSide) ?? recipes[0];
  const [side, setSide] = useState<CookbookSide>(startSide);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [selected, setSelected] = useState<Recipe>(startRecipe);
  const [portions, setPortions] = useState(startRecipe.servings);
  const [saved, setSaved] = useState<number[]>([]);
  const ideas=useFoodIdeas();
  const picked=new Set(ideas.map(d=>d.id));
  const [signedIn, setSignedIn] = useState(false);
  const [showOwnRecipe, setShowOwnRecipe] = useState(startAddingRecipe);
  const [notice, setNotice] = useState("");
  const [customCount, setCustomCount] = useState(0);
  const [detailOpen, setDetailOpen] = useState(false);
  const detailRef=useRef<HTMLElement>(null);
  const openerRef=useRef<HTMLElement|null>(null);
  const returnTargetRef=useRef<HTMLElement|null>(null);

  const sideInfo = SIDES[side];
  const hero = HERO[side];
  const sideRecipes = useMemo(() => recipes.filter((r) => r.side === side), [recipes, side]);

  function open(recipe: Recipe, trigger?:HTMLElement) {
    setSelected(recipe);
    setPortions(recipe.servings);
    if (window.matchMedia("(max-width: 1050px)").matches) {
      openerRef.current=trigger??(document.activeElement instanceof HTMLElement?document.activeElement:null);
      returnTargetRef.current=null;
      setDetailOpen(true);
    }
  }

  function switchSide(next: CookbookSide, keepUrl = false) {
    setSide(next);
    setCategory("All");
    setQuery("");
    const first = recipes.find((r) => r.side === next)!;
    setSelected(first);
    setPortions(first.servings);
    if (!keepUrl) {
      const url = new URL(window.location.href);
      if (next === "private-chef") url.searchParams.set("side", "private-chef");
      else url.searchParams.delete("side");
      url.searchParams.delete("recipe");
      window.history.replaceState(null, "", url);
    }
  }

  useEffect(() => {
    // On a phone a linked dish opens full screen; that needs the screen size, so it waits a frame.
    const frame = requested && window.matchMedia("(max-width: 1050px)").matches ? window.requestAnimationFrame(() => setDetailOpen(true)) : 0;
    fetch("/api/meals")
      .then((r) => r.json())
      .then((data) => {
        setSignedIn(Boolean(data.signedIn));
        setSaved(data.selectedRecipeIds ?? []);
        setCustomCount(data.customRecipes?.length ?? 0);
      })
      .catch(() => setNotice("We couldn't load your saved dishes."));
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!detailOpen || !detailRef.current) return;
    const dialog=detailRef.current;
    const body=document.body, savedX=window.scrollX, savedY=window.scrollY;
    const old={overflow:body.style.overflow,position:body.style.position,top:body.style.top,left:body.style.left,right:body.style.right,width:body.style.width};
    // Fixed-body lock also prevents Safari background scroll at the ends of a long modal.
    Object.assign(body.style,{overflow:"hidden",position:"fixed",top:`-${savedY}px`,left:`-${savedX}px`,right:"0",width:"100%"});
    dialog.scrollTop=0;
    const focusable=()=>[...dialog.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex="0"]')].filter(el=>el.getClientRects().length>0&&!el.closest('[hidden]'));
    const focusFirst=()=>focusable()[0]?.focus({preventScroll:true});
    const frame=requestAnimationFrame(focusFirst);
    const key=(event:KeyboardEvent)=>{
      if(event.key==="Escape"){event.preventDefault();setDetailOpen(false);return;}
      if(event.key!=="Tab")return;
      const targets=focusable(),first=targets[0],last=targets.at(-1),active=document.activeElement;
      if(!first||!last)return;
      if(!dialog.contains(active)||(event.shiftKey&&active===first)||(!event.shiftKey&&active===last)){
        event.preventDefault();(event.shiftKey?last:first).focus({preventScroll:true});
      }
    };
    const ensureFocus=(event:FocusEvent)=>{if(event.target instanceof Node&&!dialog.contains(event.target))focusFirst()};
    const media=window.matchMedia("(max-width: 1050px)");
    const resized=()=>{if(!media.matches)setDetailOpen(false)};
    window.addEventListener("keydown",key);document.addEventListener("focusin",ensureFocus);
    if(media.addEventListener)media.addEventListener("change",resized);else media.addListener(resized);
    return()=>{
      cancelAnimationFrame(frame);window.removeEventListener("keydown",key);document.removeEventListener("focusin",ensureFocus);
      if(media.removeEventListener)media.removeEventListener("change",resized);else media.removeListener(resized);
      Object.assign(body.style,old);
      if(window.location.pathname!=="/cookbook")return;
      window.scrollTo({left:savedX,top:savedY,behavior:"instant"});
      const target=returnTargetRef.current??openerRef.current??document.querySelector<HTMLElement>('.recipe-gallery article.active .open-recipe');
      const review=Boolean(returnTargetRef.current);
      returnTargetRef.current=null;openerRef.current=null;
      if(target?.isConnected){target.focus({preventScroll:true});if(review)target.scrollIntoView({block:"center",behavior:"smooth"});}
    };
  }, [detailOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sideRecipes.filter(
      (r) =>
        (category === "All" || r.category === category) &&
        (!q || `${r.title} ${r.description} ${r.tags.join(" ")} ${r.dietary.join(" ")} ${r.ingredients.join(" ")}`.toLowerCase().includes(q)),
    );
  }, [sideRecipes, query, category]);

  const factor = portions / selected.servings;
  const scaledIngredients = useMemo(() => scaleIngredients(selected.ingredients, selected.servings, portions), [selected, portions]);
  const savedOnSide = ideas.filter(d=>d.side===side).length;
  function toggleIdea(r:Recipe){
    const action=toggleFoodIdea({id:r.id,title:r.title,category:r.category,side:r.side});
    setNotice(action==="added"?"Added to your food ideas. No account needed.":action==="removed"?"Removed from your food ideas.":"Your list has "+MAX_IDEAS+" dishes. Remove one to add another.");
    window.setTimeout(()=>setNotice(""),3200);
  }

  async function toggleMeal(recipeId: number) {
    if (!signedIn) return;
    const removing = saved.includes(recipeId);
    setSaved((current) => (removing ? current.filter((id) => id !== recipeId) : [...current, recipeId]));
    try {
      const response = await fetch(
        removing ? `/api/meals?type=selection&id=${recipeId}` : "/api/meals",
        removing ? { method: "DELETE" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "selection", recipeId }) },
      );
      if (!response.ok) throw new Error(String(response.status));
      setNotice(removing ? "Removed." : side === "meal-prep" ? "Added to your meal plan ✓" : "Added to your dinner wishlist ✓");
      window.setTimeout(() => setNotice(""), 2400);
    } catch {
      setSaved((current) => (removing ? [...current, recipeId] : current.filter((id) => id !== recipeId)));
      setNotice("That didn't save. Please try again.");
    }
  }

  async function submitOwnRecipe(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signedIn) {
      window.location.assign(signInHere());
      return;
    }
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const response = await fetch("/api/meals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(String(response.status));
      setCustomCount((count) => count + 1);
      setShowOwnRecipe(false);
      setNotice("Your recipe was added to your Driftline meal plan ✓");
      window.setTimeout(() => setNotice(""), 3000);
    } catch {
      setNotice("Please complete the recipe title, ingredients, and directions, then try again.");
    }
  }

  const credit = selected.photoCredit;

  return (
    <main className="cookbook">
      <SiteHeader current="/cookbook" />
      <nav className="dp-subnav" aria-label="Cookbook">
        {side === "meal-prep" ? (
          <>
            <a href="/meal-prep">← Weekly meals</a>
            <a href="/meal-prep#pricing">Visit pricing</a>
            {signedIn&&<a href="/account">My account</a>}
            <a className="dp-subnav-cta" href="/contact?about=weekly#message">Talk to Casey →</a>
          </>
        ) : (
          <>
            <a href="/private-chef">← Private chef</a>
            <a href="/private-chef#experience">The experience</a>
            {signedIn&&<a href="/account">My account</a>}
            <a className="dp-subnav-cta" href="/contact?about=dinner#message">Talk to Casey →</a>
          </>
        )}
      </nav>

      <section className="book-hero">
        <div>
          <div className="book-sides" role="tablist" aria-label="Cookbook side">
            {(Object.keys(SIDES) as CookbookSide[]).map((key) => (
              <button key={key} role="tab" aria-selected={side === key} className={side === key ? "on" : ""} onClick={() => switchSide(key)}>
                {SIDES[key].label}
              </button>
            ))}
          </div>
          <p>{hero.kicker}</p>
          <h1>
            {hero.title[0]}
            <br />
            {hero.title[1]}
          </h1>
          <span>{hero.lede}</span>
          <div className="hero-choice">
            <strong>{savedOnSide}</strong>
            <span>{hero.countLabel}</span>
            {side === "meal-prep" ? signedIn ? <button onClick={() => setShowOwnRecipe(true)}>+ Add a recipe to my account{customCount ? ` (${customCount} saved)` : ""}</button> : <a className="book-own-idea" href="/contact?about=weekly#message">Request a different dish ↗</a> : null}
          </div>
        </div>
        <div className="book-photo-wrap">
          <img src={side==="meal-prep"?"/cookbook/mp/baked-falafel-bowls-with-herbed-rice-and-roasted-vegetables.webp":"/cookbook/pc/steamed-clams-in-garlic-white-wine-butter-with-grilled-bread.webp"} srcSet={side==="meal-prep"?"/cookbook/mp/baked-falafel-bowls-with-herbed-rice-and-roasted-vegetables-sm.webp 640w, /cookbook/mp/baked-falafel-bowls-with-herbed-rice-and-roasted-vegetables.webp 1400w":"/cookbook/pc/steamed-clams-in-garlic-white-wine-butter-with-grilled-bread-sm.webp 640w, /cookbook/pc/steamed-clams-in-garlic-white-wine-butter-with-grilled-bread.webp 1400w"} sizes="(max-width:650px) 100vw, 45vw" width={1400} height={1050} alt={side==="meal-prep"?"Four boxes of falafel, herbed rice and vegetables":"Steamed clams in a pan with grilled bread"} loading="eager" fetchPriority="high" decoding="async"/>
          <span className="book-photo-credit">{side==="meal-prep"?"Menu inspiration · Ella Olsson / Pexels":"Menu inspiration · Nadin Sh / Pexels"}</span>
          <aside aria-label="Cookbook facts">
            <strong>{sideRecipes.length}</strong><span>{side==="meal-prep"?"recipes":"dishes"}</span>
            <strong>{sideInfo.categories.length}</strong><span>{side==="meal-prep"?"types":"courses"}</span>
            <strong>{sideInfo.min}–{sideInfo.max}</strong><span>{sideInfo.unit}</span>
          </aside>
        </div>
      </section>

      <nav className="book-collections" aria-label="Driftline cookbook collections">
        {side==="meal-prep"?<a href="/cookbook?side=private-chef">Browse private chef dinner menus ↗</a>:<a href="/cookbook">Browse weekly meal prep menus ↗</a>}
      </nav>
      <div className="book-ideas-wrap"><FoodIdeas topic={side==="meal-prep"?"weekly":"dinner"}/></div>
      <section className="book-tools">
        <label>
          <span aria-hidden="true">⌕</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by dish, ingredient, or diet…" aria-label="Search recipes" />
        </label>
        <div>
          {[...new Set(["All", ...sideInfo.categories])].map((c) => (
            <button key={c} className={category === c ? "active" : ""} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
        <b>
          {filtered.length} {filtered.length === 1 ? "dish" : "dishes"}
        </b>
      </section>

      <div className="book-layout">
        <section className="recipe-gallery">
          {filtered.length === 0 ? <p className="book-empty">No dishes match that search yet.</p> : null}
          {filtered.map((r) => (
            <article
              key={r.id}
              className={selected.id === r.id ? "active" : ""}
              onClick={(e) => open(r,e.currentTarget.querySelector<HTMLElement>(".open-recipe")??undefined)}
            >
              <button
                className={picked.has(r.id) ? "save on" : "save"}
                aria-label={`${picked.has(r.id) ? "Remove" : hero.choose}: ${r.title}`}
                aria-pressed={picked.has(r.id)}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleIdea(r);
                }}
              >
                {picked.has(r.id) ? "✓ Added" : "+ Add idea"}
              </button>
              <DishPhoto src={r.image ? smallImage(r.image) : ""} alt={r.title} label={r.category} loading="lazy" />
              <div>
                <small>{r.category}</small>
                <h2>{r.title}</h2>
                <p>
                  {r.side === "meal-prep" ? (isDessert(r) ? "Dessert · " : `${effortOf(r)} · `) : ""}
                  {r.active} min active · {r.total} min total
                </p>
                <span>
                  {[...new Set([...r.dietary, ...r.tags])].slice(0, 2).map((t) => (
                    <i key={t}>{t}</i>
                  ))}
                </span>
                <button
                  type="button"
                  className="open-recipe"
                  aria-label={`View full recipe for ${r.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    open(r,e.currentTarget);
                  }}
                >
                  View full recipe →
                </button>
              </div>
            </article>
          ))}
        </section>

        <aside
          id="recipe-detail" ref={detailRef} className={`recipe-detail${detailOpen ? " open" : ""}`}
          role={detailOpen ? "dialog" : undefined}
          aria-modal={detailOpen ? "true" : undefined}
          aria-label={detailOpen ? `${selected.title} recipe details` : undefined}
        >
          <button className="detail-close" type="button" onClick={() => setDetailOpen(false)} aria-label="Close recipe details">
            ×
          </button>
          <div className="detail-photo">
            <DishPhoto src={selected.image} alt={selected.title} label={selected.category} loading="lazy" />
            {!selected.image ? null : credit.source === "Driftline" ? (
              <span>PHOTO BY CHEF CASEY</span>
            ) : (
              <span className="photo-credit">
                Photo inspiration: {credit.page ? <a href={credit.page} target="_blank" rel="noreferrer">{credit.author} / {credit.source}</a> : `${credit.author} / ${credit.source}`}
              </span>
            )}
          </div>
          <div className="detail-title">
            <small>
              {SIDES[selected.side].label} · {selected.category}
            </small>
            <h2>{selected.title}</h2>
            <p>{selected.description}</p>
            {selected.dietary.length ? (
              <div className="detail-diet">
                {selected.dietary.map((d) => (
                  <i key={d}>{d}</i>
                ))}
              </div>
            ) : null}
          </div>
          <div className="detail-meta">
            <span>
              <small>ACTIVE</small>
              <b>{selected.active} min</b>
            </span>
            <span>
              <small>TOTAL</small>
              <b>{selected.total} min</b>
            </span>
            <span>
              <small>ALLERGENS</small>
              <b>{selected.allergens.length ? selected.allergens.join(", ") : "None of the major 9"}</b>
            </span>
          </div>
          {selected.side === "meal-prep" ? (
            <p className={`effort-note effort-${isDessert(selected) ? "dessert" : effortOf(selected).split(" ")[0].toLowerCase()}`}>
              {isDessert(selected) ? (
                <>
                  <b>Dessert.</b> Every plan includes one dessert; it doesn&apos;t use one of your entrée choices.
                </>
              ) : (
                <>
                  <b>{effortOf(selected)}.</b>{" "}
                  {effortOf(selected) === "Big project"
                    ? "A longer cook, so a visit can include one big project. Pair it with easier dishes."
                    : "Fits easily into a visit alongside your other picks."}{" "}
                  Every plan is 2 to 5 meals, plus an optional dessert.
                </>
              )}
            </p>
          ) : null}
          <div className="portion-tool">
            <div>
              <small>{selected.side === "meal-prep" ? "PORTION CALCULATOR" : "GUEST CALCULATOR"}</small>
              <strong>
                {selected.yieldNote} · scale to {portions} {sideInfo.unit}
              </strong>
            </div>
            <button aria-label={`Fewer ${sideInfo.unit}`} onClick={() => setPortions(Math.max(sideInfo.min, portions - sideInfo.step))}>
              −
            </button>
            <b>{portions}</b>
            <button aria-label={`More ${sideInfo.unit}`} onClick={() => setPortions(Math.min(sideInfo.max, portions + sideInfo.step))}>
              +
            </button>
            <span>{factor.toFixed(2)}× batch</span>
          </div>
                    <div className="recipe-actions">
            <button aria-pressed={picked.has(selected.id)} onClick={() => toggleIdea(selected)}>{picked.has(selected.id) ? hero.chosen : hero.choose}</button>
            <button onClick={() => window.print()}>Print recipe</button>
          </div>
          <div className="book-detail-next"><a href="/cookbook#food-ideas" onClick={e=>{e.preventDefault();if(detailOpen){returnTargetRef.current=document.querySelector<HTMLElement>("#food-ideas summary");setDetailOpen(false)}else document.querySelector("#food-ideas")?.scrollIntoView({behavior:"smooth"})}}>Review food ideas ↗</a>
            {signedIn&&<button onClick={()=>toggleMeal(selected.id)}>{saved.includes(selected.id)?"Remove from my account":"Also save to my account"}</button>}
          </div>
          <section className="book-section ingredients">
            <h3>Ingredients</h3>
            {scaledIngredients.map((x, i) => (
              <p key={i}>
                <span>□</span>
                {x}
              </p>
            ))}
          </section>
          <section className="book-section">
            <h3>Method</h3>
            <ol>
              {selected.directions.map((x, i) => (
                <li key={i}>
                  <b>{i + 1}</b>
                  <span>{x}</span>
                </li>
              ))}
            </ol>
          </section>
          <div className="production-grid">
            <section>
              <h3>Equipment</h3>
              <ul>
                {selected.equipment.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </section>
            <section>
              <h3>Chef&apos;s notes</h3>
              <p className="chef-notes">{selected.chefNotes}</p>
            </section>
          </div>
          <section className="safety-notes">
            <div>
              <b>FOOD SAFETY</b>
              <p>{selected.safety}</p>
            </div>
            {selected.makeAhead ? (
              <div>
                <b>MAKE AHEAD</b>
                <p>{selected.makeAhead}</p>
              </div>
            ) : null}
            <div>
              <b>STORAGE</b>
              <p>{selected.storage}</p>
            </div>
            {selected.reheating ? (
              <div>
                <b>REHEATING</b>
                <p>{selected.reheating}</p>
              </div>
            ) : null}
          </section>

          <footer>
            <p>Driftline Provisions recipe. Always check the household&apos;s allergy notes before cooking.</p>
            <p>Food safety guidance follows USDA/FDA recommendations for cooking, cooling, storage and reheating.</p>
          </footer>
        </aside>
      </div>

      {notice ? (
        <div className="book-notice" role="status">
          {notice}
        </div>
      ) : null}

      {showOwnRecipe && signedIn ? (
        <div className="recipe-modal" role="dialog" aria-modal="true" aria-labelledby="own-recipe-title">
          <form onSubmit={submitOwnRecipe}>
            <button className="modal-close" type="button" onClick={() => setShowOwnRecipe(false)} aria-label="Close">
              ×
            </button>
            <p>YOUR FAMILY RECIPE</p>
            <h2 id="own-recipe-title">What would you like us to make?</h2>
            <span>Enter the full recipe below. Your chef will review it with your household notes before scheduling.</span>
            <label>
              Recipe name
              <input name="title" required placeholder="Grandma's chicken and dumplings" />
            </label>
            <div className="own-row">
              <label>
                Servings
                <input name="servings" type="number" min="1" max="50" defaultValue="4" />
              </label>
              <label>
                Recipe link, if available
                <input name="sourceUrl" type="url" placeholder="https://…" />
              </label>
            </div>
            <label>
              Ingredients
              <textarea name="ingredients" required placeholder={"List each ingredient and amount on its own line\n2 cups flour\n1 tsp salt…"} />
            </label>
            <label>
              Directions
              <textarea name="directions" required placeholder={"Write each step in order\n1. Preheat the oven…"} />
            </label>
            <label>
              Notes for your chef
              <textarea name="notes" placeholder="Family traditions, preferred brands, substitutions, or anything that makes it taste right." />
            </label>
            <button className="submit-recipe">
              Add recipe to my meal plan <span>→</span>
            </button>
            <small>{signedIn ? "This recipe will be saved privately to your account." : "You'll be asked to sign in before this recipe is saved."}</small>
          </form>
        </div>
      ) : null}
      {showOwnRecipe&&!signedIn?<div className="book-ideas-wrap"><p>You can describe a favorite recipe to Casey without signing in. <a href="/contact?about=weekly#message">Share your idea ↗</a></p></div>:null}
      <SiteFooter />
    </main>
  );
}
