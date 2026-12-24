import {staticPhotoSource} from "./public-photo-sizes";
import "./food-mosaic.css";

type Tile={src:string;alt:string;recipe?:number;href?:string;linkText?:string};
const week:Tile[]=[
{ recipe: 36, src: "/cookbook/look/salmon-shrimp-spread.webp", alt: "Meal prep trays of salmon with green beans and shrimp with roasted sweet potatoes" },
{ src: "/cookbook/look/stacked-week.webp", alt: "A week of lidded meal prep containers stacked and ready for the fridge" },
{ src: "/cookbook/look/chicken-potatoes-broccoli.webp", alt: "Sliced chicken with roasted red potatoes and broccoli in a meal prep tray" },
{ recipe: 41, src: "/cookbook/look/lentil-bowls.webp", alt: "Three glass containers of lentils, black rice, chickpeas and vegetables" },
{ recipe: 37, src: "/cookbook/look/steak-bites.webp", alt: "Steak bites with roasted potatoes and green beans" },
{ recipe: 38, src: "/cookbook/look/salmon-glass.webp", alt: "Glazed salmon over quinoa and spinach in a glass container" },
{ recipe: 34, src: "/cookbook/look/wild-rice-trays.webp", alt: "Wild rice bowls with roasted sweet potato, tomato and white beans" },
{ recipe: 39, src: "/cookbook/look/turkey-rice-green-beans.webp", alt: "A meal prep tray of rice, green beans and ground turkey with sides around it" },
{ recipe: 40, src: "/cookbook/look/chicken-plate-box.webp", alt: "Grilled chicken with rice, beans and mashed potatoes in a container" },
];
const table:Tile[]=[
{src:"/gallery/scallops.webp",alt:"Seared scallops on a white plate",href:"/cookbook?side=private-chef",linkText:"Explore dinner dishes"},
{src:"/gallery/salmon.webp",alt:"Roasted salmon with asparagus and saffron orzo"},
{src:"/gallery/dessert.webp",alt:"Dessert plated with chocolate drizzle and whipped cream"},
{src:"/gallery/shortrib.webp",alt:"Braised short rib over creamy polenta",href:"/private-chef",linkText:"Dinners at your place"},
{src:"/gallery/salad-prep.webp",alt:"Crostini, cherry tomatoes and sweet corn on a cutting board"},
];

export default function FoodMosaic({variant,availableRecipeIds}:{variant:"weekly"|"table";availableRecipeIds?:number[]}){
 const weekly=variant==="weekly";
 return <section className={"food-mosaic food-mosaic-"+variant} id={weekly?"look":"from-the-kitchen"} aria-labelledby={weekly?"week-photos":"table-photos"}>
   <div className="food-mosaic-head">
     <div><p className="food-mosaic-kicker">{weekly?"A finished week":"From Casey’s kitchen"}</p>
       <h2 id={weekly?"week-photos":"table-photos"}>{weekly?<>Open the fridge.<br/>Dinner’s <em>ready.</em></>:<>Good food.<br/><em>At your place.</em></>}</h2></div>
     <div><p>{weekly?"Portioned, labeled and ready to heat. Here’s a look at the kind of food we can prepare for your week.":"A few plates from the Driftline kitchen. There’s plenty more to explore, whether you want a week of meals or one great evening."}</p>
       <a href={weekly?"#menu":"/cookbook"}>{weekly?"Find dishes you love":"See the cookbook"} <span aria-hidden="true">↗</span></a></div>
   </div>
   <div className="food-mosaic-grid">{(weekly?week:table).map((p,i)=>{
     const linked=p.recipe!==undefined&&(!availableRecipeIds||availableRecipeIds.includes(p.recipe));
     const href=linked?"/cookbook?side=meal-prep&recipe="+p.recipe+"#recipe-detail":p.href;
     const label=linked?"See the recipe":p.linkText;
     const source=staticPhotoSource(p.src);
     const sizes=i===0
       ? `auto, (max-width:650px) 100vw, ${weekly?"53vw":"39vw"}`
       : `auto, (max-width:650px) 50vw, ${weekly?"27vw":"31vw"}`;
     const img=<img {...(source ?? {src:p.src})} sizes={source?sizes:undefined} alt={p.alt} loading="lazy" decoding="async"/>;
     return <figure className={"food-tile-"+i} key={p.src}>{href?<a href={href} aria-label={p.alt+": "+label}>{img}<figcaption>{label} <span aria-hidden="true">↗</span></figcaption></a>:img}</figure>
   })}</div>
   {weekly?<p className="food-mosaic-credit">Meal prep inspiration · Photo credits: Justin Doherty, IARA MELO &amp; Ella Olsson on Pexels; Leanna Myers &amp; Ello on Unsplash.</p>:null}
 </section>
}
